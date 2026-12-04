#!/usr/bin/env node
/**
 * 翻译门槛决策：默认每篇只发布简体中文；只有被判定「高质量」的文章才产出 tw/en/ko/ja 四份译文。
 *
 * 用法：
 *   node scripts/editorial/tools/decide-translate.mjs --run <runKey>            # 打印决策
 *   node scripts/editorial/tools/decide-translate.mjs --run <runKey> --json     # JSON（写进 translate-decision.json）
 *   node scripts/editorial/tools/decide-translate.mjs --run <runKey> --force true|false
 *   node scripts/editorial/tools/decide-translate.mjs --run <runKey> --assert-applied   # 译文落盘后校验 4 语言齐全
 *
 * 输入：`.editorial/runs/<runKey>/verify.json`（verify-article 产出：metrics/reviewer/warnings/translations）
 * 配置：`.editorial/config.json` 的 `translation.gate`（缺省用 DEFAULT_GATE）
 * 输出：`.editorial/runs/<runKey>/translate-decision.json`
 *
 * 退出码：0 = 决策完成（发不发翻译看 translate 字段）；1 = --assert-applied 未通过；2 = 缺少输入/配置错误。
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATE_PATHS } from '../lib/paths.mjs';

/**
 * 质量分模型：先过硬线，再算 0–13 的质量分，分数 ≥ minScore 才翻译。
 * 分数设计目标：约 1/4–1/3 的稿件达标（「一般只发中文，高质量才翻译」），
 * 且达标项必须同时覆盖篇幅/结构/来源/一手来源/审校置信度/审校轮次，避免单点刷分。
 */
const DEFAULT_GATE = {
  minScore: 11,
  maxScore: 13,
  minConfidence: 0.85,
  minEvidenceClaims: 30,
  maxSimilarity: 0.02,
  minPrimarySources: 1,
  requireNoWarnings: true,
};

/** verify-article 在 requireAll=false 时对缺译文的 warning，与本决策无关，比较时剔除。 */
const MISSING_TRANSLATION_WARNING = /缺少\s*(tw|en|ko|ja)\s*译文|requireAll=false/;

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function parseArgs(argv) {
  const options = { run: '', json: false, force: null, assertApplied: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--run') options.run = argv[++index];
    else if (arg === '--json') options.json = true;
    else if (arg === '--force') options.force = String(argv[++index]) === 'true';
    else if (arg === '--assert-applied') options.assertApplied = true;
    else throw new Error(`未知参数：${arg}`);
  }
  if (!options.run) throw new Error('需要 --run <runKey>');
  return options;
}

function gateConfig() {
  const config = readJson(STATE_PATHS.config, {});
  return {
    languages: config.translation?.languages || ['tw', 'en', 'ko', 'ja'],
    minReviewerConfidence: config.quality?.minReviewerConfidence ?? 0.7,
    gate: { ...DEFAULT_GATE, ...(config.translation?.gate || {}) },
  };
}

function reviewRounds(runDir) {
  let rounds = 1;
  if (!existsSync(runDir)) return rounds;
  for (const name of readdirSync(runDir)) {
    const match = /^review-round(\d+)\.json$/.exec(name);
    if (match) rounds = Math.max(rounds, Number(match[1]));
  }
  return rounds;
}

export function decide({ runKey }) {
  const runDir = join(STATE_PATHS.runs, runKey);
  const verify = readJson(join(runDir, 'verify.json'), null);
  if (!verify) throw new Error(`缺少 ${join('.editorial', 'runs', runKey, 'verify.json')}（先跑 verify-article）`);
  const { gate, languages } = gateConfig();
  const metrics = verify.metrics || {};
  const reviewer = verify.reviewer || {};
  const warnings = (verify.warnings || []).filter((warning) => !MISSING_TRANSLATION_WARNING.test(String(warning)));
  const rounds = reviewRounds(runDir);

  // 硬线：任何一条不过都不翻译（分数再高也没用）
  const hard = [
    { name: 'reviewVerdict', ok: reviewer.verdict === 'pass', actual: reviewer.verdict, expected: 'pass' },
    { name: 'confidence', ok: Number(reviewer.confidence || 0) >= gate.minConfidence, actual: reviewer.confidence, expected: `≥${gate.minConfidence}` },
    { name: 'primarySources', ok: Number(metrics.primarySources || 0) >= gate.minPrimarySources, actual: metrics.primarySources, expected: `≥${gate.minPrimarySources}` },
    { name: 'similarity', ok: Number(metrics.maxSimilarity ?? 1) <= gate.maxSimilarity, actual: metrics.maxSimilarity, expected: `≤${gate.maxSimilarity}` },
    { name: 'warnings', ok: !gate.requireNoWarnings || warnings.length === 0, actual: warnings.length, expected: gate.requireNoWarnings ? 0 : '任意' },
  ];
  if (Number.isFinite(metrics.evidenceClaims)) {
    hard.push({
      name: 'evidenceClaims',
      ok: metrics.evidenceClaims >= gate.minEvidenceClaims,
      actual: metrics.evidenceClaims,
      expected: `≥${gate.minEvidenceClaims}`,
    });
  }

  // 质量分：篇幅/结构/来源/一手来源/置信度/审校轮次各 0–2 分，相似度 -1–1 分，满分 13
  // 校准：历史 21 篇里约 5 篇达标（≈24%），对应「一般只发中文，高质量才翻译」。
  const parts = [
    { name: 'cjk', value: Number(metrics.cjk || 0), points: metrics.cjk >= 2500 ? 2 : metrics.cjk >= 2300 ? 1 : 0, detail: `${metrics.cjk} 汉字（≥2500 得 2 / ≥2300 得 1）` },
    { name: 'h2', value: Number(metrics.h2 || 0), points: metrics.h2 >= 9 ? 2 : metrics.h2 >= 8 ? 1 : 0, detail: `${metrics.h2} 个小节（≥9 得 2 / ≥8 得 1）` },
    { name: 'sources', value: Number(metrics.sources || 0), points: metrics.sources >= 5 ? 2 : metrics.sources >= 4 ? 1 : 0, detail: `${metrics.sources} 条来源（≥5 得 2 / ≥4 得 1）` },
    { name: 'primarySources', value: Number(metrics.primarySources || 0), points: metrics.primarySources >= 3 ? 2 : metrics.primarySources >= 2 ? 1 : 0, detail: `${metrics.primarySources} 条一手（≥3 得 2 / ≥2 得 1）` },
    { name: 'confidence', value: Number(reviewer.confidence || 0), points: reviewer.confidence >= 0.9 ? 2 : reviewer.confidence >= 0.85 ? 1 : 0, detail: `复核置信度 ${reviewer.confidence}（≥0.9 得 2 / ≥0.85 得 1）` },
    { name: 'reviewRounds', value: rounds, points: rounds <= 1 ? 2 : rounds <= 2 ? 1 : 0, detail: `审校 ${rounds} 轮（1 轮得 2 / 2 轮得 1）` },
    { name: 'similarity', value: metrics.maxSimilarity, points: metrics.maxSimilarity <= 0.003 ? 1 : metrics.maxSimilarity <= 0.01 ? 0 : -1, detail: `最高站内相似度 ${metrics.maxSimilarity}` },
  ];
  const score = parts.reduce((sum, part) => sum + part.points, 0);
  const failedHard = hard.filter((check) => !check.ok);
  const translate = failedHard.length === 0 && score >= gate.minScore;

  return {
    version: 1,
    runKey,
    slug: verify.slug,
    decidedAt: new Date().toISOString(),
    mode: 'gated',
    translate,
    languages: translate ? languages : [],
    score,
    minScore: gate.minScore,
    maxScore: gate.maxScore,
    hard,
    parts,
    reasons: translate
      ? [`质量分 ${score}/${gate.maxScore} ≥ ${gate.minScore}，硬线全部通过`]
      : [
          ...failedHard.map((check) => `硬线未过：${check.name}=${check.actual}（要求 ${check.expected}）`),
          ...(failedHard.length === 0 && score < gate.minScore ? [`质量分 ${score}/${gate.maxScore} < ${gate.minScore}`] : []),
        ],
    warnings,
  };
}

function assertApplied({ runKey, languages }) {
  const verify = readJson(join(STATE_PATHS.runs, runKey, 'verify.json'), null);
  if (!verify) throw new Error(`缺少 verify.json`);
  const config = readJson(STATE_PATHS.config, {});
  const minConfidence = config.quality?.minReviewerConfidence ?? 0.7;
  const problems = [];
  for (const lang of languages) {
    const entry = verify.translations?.[lang];
    if (!entry) problems.push(`${lang}: verify.json 无该语言`);
    else if (!entry.exists) problems.push(`${lang}: 译文文件缺失`);
    else if (!entry.ok) problems.push(`${lang}: 静态校验未通过`);
    else if (entry.verdict !== 'pass') problems.push(`${lang}: 复核 verdict=${entry.verdict}`);
    else if (Number(entry.confidence || 0) < minConfidence) problems.push(`${lang}: confidence=${entry.confidence} < ${minConfidence}`);
  }
  const decision = readJson(join(STATE_PATHS.runs, runKey, 'translate-decision.json'), null);
  if (decision?.translate === true && languages.length !== (decision.languages || []).length) {
    problems.push(`决策要求 ${(decision.languages || []).length} 语言，实际校验 ${languages.length} 语言`);
  }
  return problems;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { languages } = gateConfig();
  let decision = decide({ runKey: options.run });
  if (options.force !== null) {
    const original = decision.reasons.slice();
    decision = {
      ...decision,
      forced: options.force,
      translate: options.force,
      languages: options.force ? languages : [],
      reasons: options.force
        ? [`人工强制翻译（原决策：${original.join('；')}）`]
        : ['人工强制只发简体中文'],
    };
  }
  const decisionFile = join(STATE_PATHS.runs, options.run, 'translate-decision.json');
  if (existsSync(join(STATE_PATHS.runs, options.run))) {
    writeFileSync(decisionFile, `${JSON.stringify(decision, null, 2)}\n`);
  }

  if (options.assertApplied) {
    const problems = assertApplied({ runKey: options.run, languages });
    if (problems.length) {
      console.log(`译文落盘校验失败：\n- ${problems.join('\n- ')}`);
      process.exit(1);
    }
    console.log(`译文落盘校验通过：${languages.join('/')} 全部存在、静态校验通过、复核 pass 且 confidence ≥ 门槛`);
    return;
  }

  if (options.json) {
    console.log(JSON.stringify(decision, null, 2));
    return;
  }
  console.log(`翻译决策：${decision.translate ? '翻译 4 语言（tw/en/ko/ja）' : '只发简体中文'}`);
  console.log(`质量分：${decision.score}/${decision.maxScore}（门槛 ${decision.minScore}）`);
  for (const part of decision.parts) if (part.points < 2) console.log(`  · ${part.name}: ${part.detail} → ${part.points} 分`);
  for (const check of decision.hard) if (!check.ok) console.log(`  ✗ 硬线 ${check.name}=${check.actual}（要求 ${check.expected}）`);
  if (decision.translate) console.log('硬线与质量分均通过。');
  console.log(`已写：${decisionFile}`);
  console.log(`说明：${decision.translate ? '继续走 10–13 步翻译与多语复核' : '跳过 10–13 步，直接进入落盘/门禁/提交'}`);
}

if (process.argv[1] && process.argv[1].endsWith('decide-translate.mjs')) {
  try {
    main();
  } catch (error) {
    console.error(`decide-translate: ${error.message}`);
    process.exit(2);
  }
}
