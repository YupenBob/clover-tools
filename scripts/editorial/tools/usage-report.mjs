#!/usr/bin/env node
/**
 * 单 tick 成本归集：读 DSH 会话日志（含子代理会话），按子代理 label 归集 token 与美元成本。
 *
 * 用法：
 *   node scripts/editorial/tools/usage-report.mjs --run 2026-11-14T18        # 按运行记录的 date/slot 推导时间窗
 *   node scripts/editorial/tools/usage-report.mjs --from <iso> --to <iso>     # 自定义窗口（+08:00 或 Z）
 *   node scripts/editorial/tools/usage-report.mjs --baseline                  # 汇总已有 .editorial/usage/*.json
 *
 * 计价来源：pi-ai dist/providers/data/deepseek.json 的 deepseek-flash
 *   input $0.3/Mtok, cacheRead $0.006/Mtok, output $1.2/Mtok（可用 .editorial/config.json 的 pricing 覆盖）
 *
 * 说明：DSH 会话日志里每个 assistant/message 的 data.usage 记录一次模型调用的
 * inputTokens / cacheReadTokens / outputTokens。cacheRead 单价只有输入的 1/50，
 * 所以“总 token 数”不等于成本；本脚本按真实单价折算。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { STATE_PATHS, rootPath } from '../lib/paths.mjs';

const SESSIONS_DIR = join(homedir(), '.dsh', 'sessions', '--home-ubuntu-Clovertools--');
const DEFAULT_PRICING = { input: 0.3, cacheRead: 0.006, output: 1.2 }; // USD / Mtok
const TZ_OFFSET_MS = 8 * 3600 * 1000;

function parseArgs(argv) {
  const options = { runs: [], from: '', to: '', baseline: false, quiet: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--run') options.runs.push(argv[++i]);
    else if (arg === '--from') options.from = argv[++i];
    else if (arg === '--to') options.to = argv[++i];
    else if (arg === '--baseline') options.baseline = true;
    else if (arg === '--quiet') options.quiet = true;
    else throw new Error(`未知参数：${arg}`);
  }
  return options;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function pricing() {
  const config = readJson(STATE_PATHS.config, {});
  return { ...DEFAULT_PRICING, ...(config.pricing || {}) };
}

/**
 * 时间窗：一律用 runKey 的 date+slot 推导（槽位 start-10min → start+150min）。
 * 不依赖运行记录里的 startedAt/finishedAt：自动 tick 的记录两者相等，人工补记的又会晚于实际开始。
 * tick 实测 40–70 分钟结束，2.5 小时窗口既能覆盖最慢一次，也不会把之后的对话/压缩算进来。
 */
export function windowForRun(runKey) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})$/.exec(runKey || '');
  if (!match) return null;
  const start = Date.parse(`${match[1]}T${match[2]}:00:00+08:00`);
  if (!Number.isFinite(start)) return null;
  return { start: start - 10 * 60 * 1000, end: start + 150 * 60 * 1000 };
}

function decompress(file) {
  return execFileSync('zstd', ['-dc', file], { maxBuffer: 512 * 1024 * 1024, encoding: 'utf8' });
}

/**
 * 归集一个会话文件在窗口内的 usage。
 * @returns {{label:string, depth:number, steps:number, input:number, cacheRead:number, output:number, byModel:Record<string,number>}}
 */
function collectSession(file, start, end) {
  let label = '';
  let depth = 0;
  const totals = { steps: 0, input: 0, cacheRead: 0, output: 0 };
  let text;
  try {
    text = decompress(file);
  } catch {
    return null;
  }
  for (const line of text.split('\n')) {
    if (!line || line[0] !== '{') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === 'session') depth = event.delegationDepth ?? 0;
    if (event.type === 'subagent/descriptor') label = event.data?.label || label;
    const usage = event.data?.usage;
    if (!usage) continue;
    const time = event.time;
    if (typeof time === 'number' && (time < start || time >= end)) continue;
    totals.steps += 1;
    totals.input += usage.inputTokens || 0;
    totals.cacheRead += usage.cacheReadTokens || 0;
    totals.output += usage.outputTokens || 0;
  }
  if (totals.steps === 0) return null;
  return { label: label || (depth === 0 ? 'lead' : 'subagent'), depth, ...totals };
}

function costOf(totals, rates) {
  return (
    (totals.input / 1e6) * rates.input +
    (totals.cacheRead / 1e6) * rates.cacheRead +
    (totals.output / 1e6) * rates.output
  );
}

/** 阶段归并：把子代理 label 归到大类，方便一眼看谁贵。 */
function stageOf(label) {
  const lower = String(label || '').toLowerCase();
  if (label === 'lead') return 'lead';
  // 顺序很重要：多语审校的 label 里常带 translations 字样，必须先判 i18n。
  if (/i18n|multilingual/.test(lower)) return 'review-i18n';
  if (/writ|draft/.test(lower)) return 'writer';
  if (/review|recheck|audit/.test(lower)) return /lang|translat|en |ko |ja |多语/.test(lower) ? 'review-i18n' : 'review-zh';
  if (/translat/.test(lower)) return 'translate';
  return 'other';
}

export function reportWindow({ start, end, runKey = '', quiet = false }) {
  const rates = pricing();
  const files = [];
  if (existsSync(SESSIONS_DIR)) {
    const candidates = [];
    for (const entry of readdirSync(SESSIONS_DIR)) {
      const file = join(SESSIONS_DIR, entry, 'session.v4.jsonl.zstd');
      if (!existsSync(file)) continue;
      candidates.push({ file, mtime: statSync(file).mtimeMs, size: statSync(file).size });
    }
    // 主会话（最大日志）mtime 可能滞后于实际写入；总是纳入并按事件时间过滤，避免漏掉 Lead 成本。
    const maxSize = candidates.reduce((max, item) => Math.max(max, item.size), 0);
    for (const item of candidates) {
      const inWindow = item.mtime >= start - 3600_000 && item.mtime <= end + 3600_000;
      if (inWindow || item.size === maxSize) files.push(item.file);
    }
  }
  const sessions = [];
  for (const file of files) {
    const collected = collectSession(file, start, end);
    if (!collected) continue;
    collected.stage = stageOf(collected.label);
    collected.cost = Number(costOf(collected, rates).toFixed(4));
    sessions.push(collected);
  }
  sessions.sort((a, b) => b.cost - a.cost);
  const byStage = {};
  const total = { steps: 0, input: 0, cacheRead: 0, output: 0, cost: 0 };
  for (const session of sessions) {
    const stage = (byStage[session.stage] ||= { steps: 0, input: 0, cacheRead: 0, output: 0, cost: 0 });
    for (const key of ['steps', 'input', 'cacheRead', 'output', 'cost']) stage[key] += session[key];
    for (const key of ['steps', 'input', 'cacheRead', 'output', 'cost']) total[key] += session[key];
  }
  total.cost = Number(total.cost.toFixed(4));
  const report = {
    version: 1,
    runKey,
    window: {
      from: new Date(start).toISOString(),
      to: new Date(end).toISOString(),
      fromLocal: new Date(start + TZ_OFFSET_MS).toISOString().replace('Z', '+08:00'),
      toLocal: new Date(end + TZ_OFFSET_MS).toISOString().replace('Z', '+08:00'),
    },
    pricing: rates,
    generatedAt: new Date().toISOString(),
    sessions: sessions.map((session) => ({
      label: session.label,
      stage: session.stage,
      steps: session.steps,
      input: session.input,
      cacheRead: session.cacheRead,
      output: session.output,
      cost: session.cost,
    })),
    byStage,
    total,
  };
  // 外部后端（Codex）：单独记账，不折美元，也不混进 DSH 的成本合计
  if (runKey) {
    const codexFile = join(STATE_PATHS.dir, 'usage', `${runKey}.codex.json`);
    const codexRecord = readJson(codexFile, null);
    if (codexRecord?.attempts?.length) {
      report.external = codexRecord.attempts.map((attempt) => ({
        stage: attempt.stage,
        attempt: attempt.attempt,
        backend: 'codex',
        model: attempt.model,
        status: attempt.status,
        tokens: attempt.usage ? attempt.usage.input + attempt.usage.output : null,
        tokensIn: attempt.usage?.input ?? null,
        tokensOut: attempt.usage?.output ?? null,
        wallSeconds: attempt.wallSeconds,
        billed: 'chatgpt-plan-allowance',
        reason: attempt.reason || null,
      }));
    }
  }
  if (runKey) {
    const dir = join(STATE_PATHS.dir, 'usage');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${runKey}.json`), `${JSON.stringify(report, null, 2)}\n`);
  }
  if (!quiet) printReport(report);
  return report;
}

function pad(value, width) {
  return String(value).padEnd(width);
}

function printReport(report) {
  const { total, byStage } = report;
  console.log(`窗口 ${report.window.fromLocal} → ${report.window.toLocal}${report.runKey ? ` (${report.runKey})` : ''}`);
  console.log(`${pad('阶段', 14)}${pad('会话', 5)}${pad('步数', 6)}${pad('新输入', 10)}${pad('缓存读', 10)}${pad('输出', 9)}${pad('成本', 9)}`);
  for (const [stage, value] of Object.entries(byStage).sort((a, b) => b[1].cost - a[1].cost)) {
    console.log(
      `${pad(stage, 14)}${pad(report.sessions.filter((s) => s.stage === stage).length, 5)}${pad(value.steps, 6)}` +
        `${pad(`${Math.round(value.input / 1000)}k`, 10)}${pad(`${(value.cacheRead / 1e6).toFixed(1)}M`, 10)}` +
        `${pad(`${Math.round(value.output / 1000)}k`, 9)}${pad(`$${value.cost.toFixed(3)}`, 9)}`,
    );
  }
  console.log(
    `${pad('合计', 14)}${pad(report.sessions.length, 5)}${pad(total.steps, 6)}` +
      `${pad(`${Math.round(total.input / 1000)}k`, 10)}${pad(`${(total.cacheRead / 1e6).toFixed(1)}M`, 10)}` +
      `${pad(`${Math.round(total.output / 1000)}k`, 9)}${pad(`$${total.cost.toFixed(3)}`, 9)}`,
  );
  const tokens = total.input + total.cacheRead + total.output;
  const shares = tokens
    ? `token 占比：缓存读 ${((total.cacheRead / tokens) * 100).toFixed(1)}%｜输出 ${((total.output / tokens) * 100).toFixed(1)}%`
    : '';
  const costShares = total.cost
    ? `成本占比：输出 ${((total.output / 1e6 * report.pricing.output / total.cost) * 100).toFixed(0)}%｜新输入 ${((total.input / 1e6 * report.pricing.input / total.cost) * 100).toFixed(0)}%｜缓存 ${((total.cacheRead / 1e6 * report.pricing.cacheRead / total.cost) * 100).toFixed(0)}%`
    : '';
  console.log(`${shares}｜${costShares}`);
  for (const external of report.external ?? []) {
    const minutes = (external.wallSeconds / 60).toFixed(1);
    const tokens = external.tokens === null ? 'n/a' : `${Math.round((external.tokensIn ?? 0) / 1000)}k/输出 ${Math.round((external.tokensOut ?? 0) / 1000)}k`;
    console.log(
      `外部后端 ${external.backend}  ${external.stage} ${external.attempt} 次  tokens ${tokens}  用时 ${minutes}m  ${external.status === 'ok' ? '' : `[${external.status}] `}（ChatGPT/Codex 套餐额度，未折美元）`,
    );
  }
  const externalNote = (report.external ?? []).length > 0 ? ' + codex(套餐额度)' : '';
  console.log(`简报：成本 $${total.cost.toFixed(2)}（${Object.entries(byStage).sort((a, b) => b[1].cost - a[1].cost).map(([stage, value]) => `${stage} ${value.cost.toFixed(2)}`).join(' / ')}）${externalNote}`);
}

function baseline() {
  const dir = join(STATE_PATHS.dir, 'usage');
  if (!existsSync(dir)) throw new Error('还没有 .editorial/usage/ 记录');
  const rows = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson(join(dir, name), null))
    .filter(Boolean)
    .sort((a, b) => String(a.runKey).localeCompare(String(b.runKey)));
  const summary = rows.map((row) => ({
    runKey: row.runKey,
    cost: row.total.cost,
    output: row.total.output,
    steps: row.total.steps,
    stages: Object.fromEntries(Object.entries(row.byStage).map(([stage, value]) => [stage, value.cost])),
  }));
  console.log(JSON.stringify(summary, null, 2));
  const average = rows.length ? rows.reduce((sum, row) => sum + row.total.cost, 0) / rows.length : 0;
  console.log(`平均 $${average.toFixed(3)}/tick（${rows.length} 个 tick）`);
  return summary;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.baseline) {
    baseline();
    return;
  }
  if (options.from && options.to) {
    const start = Date.parse(options.from);
    const end = Date.parse(options.to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('--from/--to 需要合法 ISO 时间');
    reportWindow({ start, end, quiet: options.quiet });
    return;
  }
  const runs = options.runs.length ? options.runs : [latestRun()];
  for (const runKey of runs) {
    const window = windowForRun(runKey);
    if (!window) throw new Error(`无法推导 ${runKey} 的时间窗`);
    reportWindow({ ...window, runKey, quiet: options.quiet });
  }
}

function latestRun() {
  if (!existsSync(STATE_PATHS.runs)) throw new Error('缺少 .editorial/runs/');
  const keys = readdirSync(STATE_PATHS.runs)
    .filter((name) => /^\d{4}-\d{2}-\d{2}T\d{2}\.json$/.test(name))
    .map((name) => name.replace(/\.json$/, ''))
    .sort();
  if (!keys.length) throw new Error('没有运行记录');
  return keys[keys.length - 1];
}

if (process.argv[1] && process.argv[1].endsWith('usage-report.mjs')) {
  try {
    main();
  } catch (error) {
    console.error(`usage-report: ${error.message}`);
    process.exit(1);
  }
}
