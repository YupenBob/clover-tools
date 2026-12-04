#!/usr/bin/env node
/**
 * 译文「机械问题」预检：把过去触发 i18n 审校 fail 的两类问题（tw 的 s2t 错字、ko/ja 正文残留中文 UI 文案）
 * 在 LLM 审校之前用脚本挡住，省掉一整轮 i18n 审校（≈$0.12/次）。
 *
 * 用法：
 *   node scripts/editorial/tools/precheck-i18n.mjs --slug <slug> [--langs tw,en,ko,ja] [--draft <dir>] [--json]
 * 退出码：0 通过 / 1 有 error
 *
 * 精度优先的规则（宁少报不误报，误报会阻塞发布）：
 * 1) zh UI 文案残留：与 `src/lib/visual-tool-i18n.ts` 的 zh 值比对；tw 只在「繁体写法与简体不同」时才报；
 *    引用中文 UI 并紧跟英文/目标语释义（例如 en 的「请输入有效数值」(enter a valid number)）视为合法括注；
 * 2) tw s2t 高频错字（英裏 / 公歷 / 舍入 / 叠 / 这里→這裏 等）；
 * 3) ko/en 正文出现连续汉字：引号外算 error，引号内算 warning（中文数字/UI 引用可能是有意为之）；
 * 4) ja 只查 zh UI 文案残留（日文汉字含新字体，字符级判断不可靠）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { STATE_PATHS, rootPath } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const { s2t } = require('chinese-s2t');

const LANGS = ['tw', 'en', 'ko', 'ja'];
const ZH_UI_SOURCE = rootPath('src/lib/visual-tool-i18n.ts');

function parseArgs(argv) {
  const options = { slug: '', draft: '', langs: LANGS.join(','), json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--slug') options.slug = argv[++index];
    else if (arg === '--draft') options.draft = argv[++index];
    else if (arg === '--langs') options.langs = argv[++index];
    else if (arg === '--json') options.json = true;
    else throw new Error(`未知参数：${arg}`);
  }
  if (!options.draft && !options.slug) throw new Error('需要 --slug 或 --draft');
  return options;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/** 工具页 UI 文案表：按 key 对齐 5 种语言，用于「zh 文案是否残留」的精确判断。 */
export function toolLabels(source = ZH_UI_SOURCE) {
  const text = readText(source);
  const blocks = [];
  let current = null;
  for (const line of text.split('\n')) {
    const section = /^\s{2}(zh|tw|en|ko|ja):\s*\{\s*$/.exec(line);
    if (section) {
      current = { lang: section[1], entries: [] };
      blocks.push(current);
      continue;
    }
    if (!current) continue;
    if (/^\s{2}\},?\s*$/.test(line)) {
      current = null;
      continue;
    }
    const entry = /^\s+(\w+):\s*'([^']*)'\s*,?\s*$/.exec(line);
    if (entry) current.entries.push({ key: entry[1], value: entry[2] });
  }
  // 每个工具对象内是 zh/tw/en/ko/ja 五块，按块顺序分组后按 key 对齐。
  const groups = [];
  for (let index = 0; index < blocks.length; index += 5) {
    const chunk = blocks.slice(index, index + 5);
    if (chunk.length < 5) break;
    const byLang = Object.fromEntries(chunk.map((block) => [block.lang, block.entries]));
    const keys = (byLang.zh || []).map((entry) => entry.key);
    for (let i = 0; i < keys.length; i += 1) {
      const row = { key: keys[i] };
      for (const lang of ['zh', 'tw', 'en', 'ko', 'ja']) {
        row[lang] = byLang[lang]?.[i]?.value || '';
      }
      if (row.zh.length >= 2) groups.push(row);
    }
  }
  return groups;
}

/** 正文纯文本：去掉 figure（截图说明按约定保留中文）与 img/alt。 */
export function bodyText(html) {
  return String(html || '')
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');
}

const TW_PITFALLS = [
  { pattern: /(英|公|海|\d)裏/g, hint: '长度/距离单位里的「里」写成「裏」了，应为英里/公里/海里/里程' },
  { pattern: /公歷/g, hint: '「公历」应作「公曆」，与「歷史」的「歷」不同' },
  { pattern: /舍入/g, hint: '「舍入」应作「捨入」' },
  { pattern: /(?<![\u4e00-\u9fff])叠(?![\u4e00-\u9fff])/g, hint: '「叠」应作「疊」' },
  { pattern: /(这|那|哪)里/g, hint: '「这里/那里/哪里」的「里」在繁体里应作「裏」' },
  { pattern: /(里|裏)头/g, hint: '「里头」应作「裏頭」' },
];

/** 引号区间（含中文引号「」『』与英文 "..."）。 */
function quoteSpans(text) {
  const spans = [];
  const pattern = /[「『"]([^」』"]{2,120})[」』"]/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length, inner: match[1] });
  }
  return spans;
}

function insideAny(index, spans) {
  return spans.find((span) => index >= span.start && index < span.end) || null;
}

/** 引号片段是否带释义：片段自身或紧跟 80 字内出现两个以上拉丁字母。 */
function hasGloss(text, span) {
  if (/[A-Za-z]{2,}/.test(span.inner)) return true;
  return /[A-Za-z]{2,}/.test(text.slice(span.end, span.end + 80));
}

function loadTranslation(draftDir, lang) {
  const dir = join(draftDir, 'translations');
  for (const name of [`${lang}.json`, `${lang}.body.json`]) {
    const file = join(dir, name);
    if (existsSync(file)) return { file, data: readJson(file, null) };
  }
  return { file: '', data: null };
}

export function precheckI18n({ draftDir, langs = LANGS }) {
  const labels = toolLabels();
  const result = { langs: {}, ok: true, draftDir };

  for (const lang of langs) {
    const { file, data } = loadTranslation(draftDir, lang);
    const errors = [];
    const warnings = [];
    if (!data) {
      errors.push({ rule: 'missing', message: `缺少译文文件：${join(draftDir, 'translations', `${lang}.json`)}` });
      result.langs[lang] = { file, errors, warnings };
      result.ok = false;
      continue;
    }
    const raw = [data.title, data.description, data.content, ...(data.faqs || []).flatMap((faq) => [faq.q, faq.a])]
      .filter(Boolean)
      .join('\n');
    const text = bodyText(raw);
    const spans = quoteSpans(text);

    // 1) zh UI 文案残留：只在「该标签的目标语言写法与 zh 不同」时才判定，避免 温度/重量 这类同形词误报。
    for (const row of labels) {
      const label = row.zh;
      if (!label || row[lang] === label) continue;
      let index = text.indexOf(label);
      while (index !== -1) {
        const span = insideAny(index, spans);
        const glossed = span ? hasGloss(text, span) : false;
        const context = text.slice(Math.max(0, index - 20), index + label.length + 20).trim();
        if (glossed) warnings.push({ rule: 'zh-ui-label', message: `引号内中文 UI 文案「${label}」带释义，按约定允许`, context });
        else errors.push({ rule: 'zh-ui-label', message: `正文出现未本地化的中文 UI 文案「${label}」`, context });
        index = text.indexOf(label, index + label.length);
      }
    }

    // 2) tw s2t 错字
    if (lang === 'tw') {
      for (const { pattern, hint } of TW_PITFALLS) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
          errors.push({
            rule: 'tw-s2t',
            message: hint,
            context: text.slice(Math.max(0, match.index - 18), match.index + match[0].length + 18).trim(),
          });
        }
      }
    }

    // 3) ko/en 连续汉字：引号外 error，引号内 warning
    if (lang === 'ko' || lang === 'en') {
      const pattern = /[\u3400-\u9fff]{2,}/g;
      let match;
      while ((match = pattern.exec(text)) !== null) {
        const context = text.slice(Math.max(0, match.index - 18), match.index + match[0].length + 18).trim();
        const span = insideAny(match.index, spans);
        if (span) {
          warnings.push({ rule: 'han-run-quoted', message: `引号内出现汉字「${match[0]}」，请确认是有意引用（中文数字/UI 文案）`, context });
        } else {
          errors.push({ rule: 'han-run', message: `${lang} 正文出现连续汉字「${match[0]}」`, context });
        }
      }
    }

    if (errors.length) result.ok = false;
    result.langs[lang] = { file, errors, warnings };
  }

  return result;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const draftDir = options.draft || join(STATE_PATHS.drafts, options.slug);
  const langs = options.langs.split(',').map((item) => item.trim()).filter(Boolean);
  const result = precheckI18n({ draftDir, langs });
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  let total = 0;
  for (const [lang, value] of Object.entries(result.langs)) {
    total += value.errors.length;
    console.log(`${lang}: ${value.errors.length === 0 ? 'ok' : `${value.errors.length} 个 error`}${value.warnings.length ? `（${value.warnings.length} 个 warning）` : ''}`);
    for (const error of value.errors.slice(0, 12)) {
      console.log(`  ✗ [${error.rule}] ${error.message}${error.context ? ` — …${error.context}…` : ''}`);
    }
    for (const warning of value.warnings.slice(0, 4)) {
      console.log(`  · [${warning.rule}] ${warning.message}`);
    }
  }
  console.log(`合计 ${total} 个 error`);
  if (!result.ok) process.exit(1);
}

if (process.argv[1] && process.argv[1].endsWith('precheck-i18n.mjs')) {
  try {
    main();
  } catch (error) {
    console.error(`precheck-i18n: ${error.message}`);
    process.exit(2);
  }
}
