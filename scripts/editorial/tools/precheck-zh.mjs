#!/usr/bin/env node
/**
 * zh 稿件「数字溯源」预检：正文里每个有效数字都必须能在草稿证据/复现输出/代码常量里找到出处。
 *
 * 目的：把「事实性数字写错」这类问题在 LLM 审校之前用脚本挡住 —— 上一轮 zh 审校 r1 的 4 个 blocking
 * 里有 3 个是数字/事实类，都能被这个检查提前发现，从而省掉一整轮审校（≈$0.18）。
 *
 * 用法：
 *   node scripts/editorial/tools/precheck-zh.mjs --slug <slug> [--draft <dir>] [--strict] [--json]
 *   --strict 有未溯源数字时退出码 1（tick 里用它决定「先修再送审」）
 *
 * 规则：
 * - 只对「至少 3 位数字」的 token 强制溯源（98.6 / 1024 / 9007199254740991 / 5.55e-17）；
 *   1–2 位数字只统计不拦截，避免口语量词与章节序号误报。
 * - 溯源语料：draft 的 outputs/**.{txt,json,log}、reproduce.md、evidence.json，以及（按需）src/ 里的常量。
 * - 可用 `.editorial/drafts/<slug>/numbers-allow.json`（字符串数组）显式豁免。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { STATE_PATHS, rootPath } from '../lib/paths.mjs';

const CODE_ROOTS = ['src/lib', 'src/scripts', 'src/components', 'src/pages/tools'];
const MIN_ENFORCED_DIGITS = 3;

function parseArgs(argv) {
  const options = { slug: '', draft: '', strict: false, json: false, maxUnmatched: 3, strictDigits: 5 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--slug') options.slug = argv[++index];
    else if (arg === '--draft-dir') options.draft = argv[++index];
    else if (arg === '--draft') options.draft = argv[++index];
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--max-unmatched') options.maxUnmatched = Number(argv[++index]);
    else if (arg === '--strict-digits') options.strictDigits = Number(argv[++index]);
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

function walk(dir, out = [], filter = () => true) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, out, filter);
    else if (filter(full)) out.push(full);
  }
  return out;
}

/** HTML → 纯文本；figure 截图说明与 alt 不参与（它们是截图里的中文 UI，不是断言）。 */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ');
}

const NUMBER_PATTERN = /(?<![\d.])(\d[\d,]*(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\d])/g;

export function extractNumbers(text) {
  const cleaned = String(text || '')
    .replace(/\bhttps?:\/\/\S+/g, ' ')
    .replace(/\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+Z?)?/g, ' ')
    .replace(/\b[\w.+-]+@[\w.-]+\b/g, ' ');
  const found = [];
  let match;
  while ((match = NUMBER_PATTERN.exec(cleaned)) !== null) {
    const raw = match[1];
    const token = raw.replace(/,/g, '');
    const digits = token.replace(/[^\d]/g, '').length;
    const start = Math.max(0, match.index - 26);
    const end = Math.min(cleaned.length, match.index + raw.length + 26);
    found.push({
      token,
      raw,
      digits,
      context: cleaned.slice(start, end).replace(/\s+/g, ' ').trim(),
    });
  }
  return found;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 以「数字边界」匹配 token，避免 1024 命中 10245 或 2026-11-14 里的 11。 */
export function containsNumber(corpus, token) {
  if (!corpus || !token) return false;
  const pattern = new RegExp(`(^|[^\\d.])${escapeRegExp(token)}(?!\\d)(?![\\d.])`, 'm');
  return pattern.test(corpus);
}

function codeCorpus() {
  const parts = [];
  for (const relative of CODE_ROOTS) {
    for (const file of walk(rootPath(relative), [], (path) => /\.(ts|tsx|astro|mjs|js|json)$/.test(path))) {
      parts.push(readText(file));
    }
  }
  return parts.join('\n');
}

export function precheckZh({ draftDir, strict = false, maxUnmatched = 3, strictDigits = 5 }) {
  const guideFile = join(draftDir, 'guide.json');
  const guide = readJson(guideFile, null);
  if (!guide) throw new Error(`找不到 ${guideFile}`);
  // figure（截图 alt / caption / img width height）不是正文断言：注入截图后这些属性会变成
  // 「未溯源数字」假阳性，按 htmlToText 的口径排除后再做数字溯源。
  const texts = [guide.title, guide.description, htmlToText(guide.content), ...(guide.faqs || []).flatMap((faq) => [faq.q, faq.a])];
  const numbers = extractNumbers(texts.join('\n '));

  const outputsDir = join(draftDir, 'outputs');
  const draftParts = [
    ...walk(outputsDir, [], (path) => /\.(txt|json|log|md)$/.test(path)).map(readText),
    readText(join(draftDir, 'reproduce.md')),
    readText(join(draftDir, 'evidence.json')),
    JSON.stringify(guide.sources || []),
  ];
  const allowList = readJson(join(draftDir, 'numbers-allow.json'), []);
  const allow = new Set((Array.isArray(allowList) ? allowList : []).map((item) => String(item).replace(/,/g, '')));

  const draftCorpus = draftParts.join('\n');
  let code = '';
  let codeLoaded = false;
  const matched = [];
  const unmatched = [];
  const small = [];
  const seen = new Set();

  for (const item of numbers) {
    if (seen.has(item.token)) continue;
    seen.add(item.token);
    if (allow.has(item.token)) {
      matched.push({ ...item, via: 'allow' });
      continue;
    }
    if (item.digits < MIN_ENFORCED_DIGITS) {
      small.push(item.token);
      continue;
    }
    if (containsNumber(draftCorpus, item.token)) {
      matched.push({ ...item, via: 'draft' });
      continue;
    }
    if (!codeLoaded) {
      code = codeCorpus();
      codeLoaded = true;
    }
    if (containsNumber(code, item.token)) {
      matched.push({ ...item, via: 'code' });
      continue;
    }
    unmatched.push(item);
  }

  return {
    slug: guide.slug,
    draftDir,
    summary: {
      numbers: numbers.length,
      unique: seen.size,
      matched: matched.length,
      unmatched: unmatched.length,
      smallIgnored: small.length,
    },
    unmatched,
    matchedBySource: {
      draft: matched.filter((item) => item.via === 'draft').length,
      code: matched.filter((item) => item.via === 'code').length,
      allow: matched.filter((item) => item.via === 'allow').length,
    },
    strict,
    // 正文里允许少量口语数字（如「四年 1461 天」）未进 outputs；但长数字（≥5 位）必须可溯源。
    blockers: unmatched.filter((item) => item.digits >= strictDigits),
    ok: unmatched.length === 0,
    pass: unmatched.filter((item) => item.digits >= strictDigits).length === 0 && unmatched.length <= maxUnmatched,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const draftDir = options.draft || join(STATE_PATHS.drafts, options.slug);
  const result = precheckZh({ draftDir, strict: options.strict, maxUnmatched: options.maxUnmatched, strictDigits: options.strictDigits });
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`预检（数字溯源）${result.slug}：${result.summary.matched}/${result.summary.unique} 个数字已溯源，${result.summary.unmatched} 个未溯源`);
    console.log(`来源：draft ${result.matchedBySource.draft}｜code ${result.matchedBySource.code}｜允许列表 ${result.matchedBySource.allow}`);
    if (result.blockers.length) console.log(`阻断：${result.blockers.length} 个长数字（≥${options.strictDigits} 位）没有出处`);
    for (const item of result.unmatched.slice(0, 30)) {
      console.log(`  ✗ ${item.token}  …${item.context}…`);
    }
    if (result.unmatched.length > 30) console.log(`  …还有 ${result.unmatched.length - 30} 个`);
  }
  if (options.strict && !result.pass) {
    console.log(`未通过：${result.unmatched.length} 个未溯源（阈值 ${options.maxUnmatched} 个，长数字 ≥${options.strictDigits} 位必须溯源）`);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('precheck-zh.mjs')) {
  try {
    main();
  } catch (error) {
    console.error(`precheck-zh: ${error.message}`);
    process.exit(2);
  }
}
