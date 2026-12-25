#!/usr/bin/env node
/**
 * 看守器（watchdog）：定时触发的第一道确定性闸门，决定这一趟值不值得唤醒模型。
 *
 * 用法：
 *   node scripts/editorial/watchdog.mjs [--json] [--quiet] [--no-auto-promote]
 *
 * 输出：`{ wake: boolean, reason, slot, runKey, details }`
 * - `wake=true`  → 有活要干（该跑 tick / 待推送 / 待验部署 / 选题耗尽但可自动补位）；
 * - `wake=false` → 安静跳过（暂停、当天已发够、工作区被其它任务改脏、队列空且无候选、缺 token）。
 *
 * 设计目标：让「无事可做」的那一轮只花几十个 token —— 模型只需回一行 `watchdog: skip <reason>`。
 * 本脚本不调用任何模型，不读大文件，不写仓库内容；只在 `.editorial/` 下写一行日志。
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/paths.mjs';
import { STATE_PATHS } from './lib/paths.mjs';
import { loadConfig } from './lib/config.mjs';
import { currentSlot, countRunsForDate, evaluateSafety, loadQueue, loadState, readPause, saveQueue } from './lib/state.mjs';
import { commitsAhead, fetchOrigin, pendingCommitsSafe, readToken, statusPorcelain } from './lib/git.mjs';
import { promoteQualifiedCandidate } from './lib/queue-promotion.mjs';
import { recordStageFailure } from './lib/stage-events.mjs';
import { consumeAutoTopicAttempt, readAutoTopicUsage, readDailyCodexInputTokens, shouldAutoPropose } from './lib/auto-topic-budget.mjs';
import { precheckQueueItemSources } from './lib/source-precheck.mjs';

const LOG_FILE = join(STATE_PATHS.dir, 'watchdog.log');

function parseArgs(argv) {
  const options = { json: false, quiet: false, autoPromote: true };
  for (const arg of argv) {
    if (arg === '--json') options.json = true;
    else if (arg === '--quiet') options.quiet = true;
    else if (arg === '--no-auto-promote') options.autoPromote = false;
  }
  return options;
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function foreignPrefixes() {
  return readJson(join(STATE_PATHS.dir, 'foreign-paths.json'), { paths: [] })?.paths ?? [];
}

function statusPath(line) {
  return String(line).slice(3).trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
}

/** 只关注最近的「已推送但未验证部署」记录：更早的视为历史残留（记日志，不唤醒）。 */
function pendingDeployRuns(today, maxAgeDays = 2) {
  if (!existsSync(STATE_PATHS.runs)) return { recent: [], stale: [] };
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - maxAgeDays);
  const cutoffKey = cutoff.toISOString().slice(0, 10);
  const recent = [];
  const stale = [];
  for (const name of readdirSync(STATE_PATHS.runs)) {
    if (!name.endsWith('.json')) continue;
    const record = readJson(join(STATE_PATHS.runs, name), null);
    if (!record) continue;
    const status = record.deploy?.status;
    if (status !== 'pending' && status !== 'failed') continue;
    const runKey = name.replace(/\.json$/, '');
    const date = runKey.slice(0, 10);
    (date >= cutoffKey ? recent : stale).push(runKey);
  }
  return { recent: recent.sort(), stale: stale.sort() };
}

/** 统计当天真正发布成功的 run 数（读 run 记录里的 status）。 */
function countPublishedForDate(date) {
  if (!existsSync(STATE_PATHS.runs)) return 0;
  let count = 0;
  for (const name of readdirSync(STATE_PATHS.runs)) {
    if (!name.endsWith('.json') || !name.startsWith(`${date}T`)) continue;
    const record = readJson(join(STATE_PATHS.runs, name), null);
    if (record?.status === 'published') count += 1;
  }
  return count;
}

/**
 * 候选池低于水位时自动补题：调用 import-suggest（公开搜索建议，无凭证）。
 * 失败不阻断判活，只记录；watchdog 仍按当前队列决定是否唤醒。
 */
function replenishQueue(runKey) {
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/editorial/import-suggest.mjs'), '--write', '--seeds', '40'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 8 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env },
  });
  const ok = result.status === 0;
  if (!ok) recordStageFailure('import-suggest', result.status, { runKey });
  const tailText = String(result.stdout ?? '')
    .trim()
    .slice(-400);
  try {
    appendFileSync(
      LOG_FILE,
      `${JSON.stringify({ at: new Date().toISOString(), event: 'replenish', runKey, ok, exit: result.status, ms: Date.now() - startedAt, tail: tailText })}\n`,
    );
  } catch {
    // 日志失败不影响
  }
  return { ok, exit: result.status, ms: Date.now() - startedAt, tail: tailText };
}

/** 仅在极低水位触发昂贵的 Codex 选题，并先持久化消耗次数，防止崩溃后绕过上限。 */
function proposeTopicsAutomatically(runKey, date, config) {
  // 持久化失败时抛出异常：不能在无法记账时消耗未受限的 Codex 调用。
  const consumed = consumeAutoTopicAttempt(date, config.caps.maxAutoTopicProposalsPerDay);
  if (!consumed.allowed) return { ok: false, skipped: 'daily-limit-reached', attempt: consumed.usage.count, dailyLimit: config.caps.maxAutoTopicProposalsPerDay };
  const { usage } = consumed;

  const startedAt = Date.now();
  const automaticRunKey = `auto-${runKey}`;
  const result = spawnSync(process.execPath, [
    join(ROOT, 'scripts/editorial/propose-topics.mjs'),
    '--count', String(config.caps.autoTopicProposalCount),
    '--run', automaticRunKey,
    '--apply',
    '--json',
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 18 * 60_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env },
  });
  const exit = result.status ?? 127;
  const ok = exit === 0;
  if (!ok) recordStageFailure('propose-topics', exit, { runKey });
  const tailText = String(result.stdout ?? result.stderr ?? result.error?.message ?? '').trim().slice(-400);
  try {
    appendFileSync(LOG_FILE, `${JSON.stringify({
      at: new Date().toISOString(),
      event: 'propose-topics',
      automatic: true,
      runKey,
      proposalRunKey: automaticRunKey,
      ok,
      exit,
      attempt: usage.count,
      dailyLimit: config.caps.maxAutoTopicProposalsPerDay,
      ms: Date.now() - startedAt,
      tail: tailText,
    })}\n`);
  } catch {
    // 日志失败不影响判活
  }
  return { ok, exit, ms: Date.now() - startedAt, attempt: usage.count, dailyLimit: config.caps.maxAutoTopicProposalsPerDay };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const slotInfo = currentSlot(new Date(), config);
  const runKey = `${slotInfo.date}T${slotInfo.slot}`;
  const details = {};

  const finish = (wake, reason, extra = {}) => {
    const result = { wake, reason, date: slotInfo.date, slot: slotInfo.slot, runKey, checkedAt: new Date().toISOString(), details: { ...details, ...extra } };
    try {
      mkdirSync(STATE_PATHS.dir, { recursive: true });
      appendFileSync(LOG_FILE, `${JSON.stringify({ at: result.checkedAt, wake, reason, runKey, extra })}\n`);
    } catch {
      // 日志失败不影响判断
    }
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else if (!options.quiet) console.log(`watchdog: ${wake ? 'wake' : 'skip'} ${reason}（${runKey}）`);
    return 0;
  };

  // 1. 暂停
  const pause = readPause();
  if (pause?.paused) return finish(false, 'paused', { pause });
  details.paused = false;

  // 2. 安全闸（连续失败/节流）
  const state = loadState();
  const safety = evaluateSafety(state, config);
  details.safety = safety;
  if (safety?.blocked) return finish(false, 'safety-blocked', { safety });

  // 3. 待办：未推送提交 / 待验证部署（这两件事优先于配额，属于「重要」）
  // 先 fetch，否则本地 origin/main 引用过期，会把「刚推过的提交」误判成待推送/越权
  try {
    fetchOrigin(config.git.remote);
  } catch {
    // 网络失败就按本地引用判断
  }
  // commitsAhead() 返回的是提交数组（不是数量）：这里要比较 length，否则「有未推送提交」永远判不出来
  let aheadList = [];
  try {
    aheadList = commitsAhead();
  } catch {
    aheadList = [];
  }
  const ahead = Array.isArray(aheadList) ? aheadList.length : 0;
  details.commitsAhead = aheadList;
  if (ahead > 0) {
    const pending = pendingCommitsSafe(config);
    details.pending = pending;
    if (!pending.safe) return finish(true, 'unsafe-pending-commits', { pending });
    return finish(true, 'push-pending', { commitsAhead: ahead });
  }
  const deploy = pendingDeployRuns(slotInfo.date);
  details.deployPending = deploy.recent;
  if (deploy.stale.length > 0) details.deployStale = deploy.stale;
  if (deploy.recent.length > 0) return finish(true, 'deploy-verify-pending', { runs: deploy.recent });

  // 4. 当天配额
  const runsToday = countRunsForDate(slotInfo.date);
  details.runsToday = runsToday;
  // 已发篇数单独暴露：失败/延后的尝试会占用当日趟数，需要能一眼看出「跑了几趟、发了几篇」
  details.publishedToday = countPublishedForDate(slotInfo.date);
  if (runsToday >= config.maxArticlesPerDay) return finish(false, 'daily-limit-reached', { runsToday, max: config.maxArticlesPerDay });

  // 5. 工作区脏（只记录，不唤醒：多半是同一仓库里别的任务在写，模型也无法安全处理）
  const dirty = statusPorcelain().filter((line) => !foreignPrefixes().some((prefix) => statusPath(line).startsWith(prefix)));
  details.dirty = dirty.slice(0, 8);
  if (dirty.length > 0) return finish(false, 'worktree-dirty', { dirty: dirty.slice(0, 8) });

  // 6. 推送 token
  if (!readToken()) return finish(false, 'token-missing');

  // 7. 队列（候选不足时先补题：公开搜索建议，无需凭证）
  let queue = loadQueue();
  const countCandidates = (store) => store.items.filter((item) => item.status === 'candidate').length;
  const countUsable = (store) => store.items.filter((item) =>
    (item.status === 'candidate' || item.status === 'ready') && precheckQueueItemSources(item, config).ok,
  ).length;
  const lowWatermark = config.caps?.minCandidates ?? 10;
  details.candidatesBefore = countCandidates(queue);
  if (details.candidatesBefore < lowWatermark) {
    const replenished = replenishQueue(runKey);
    details.replenish = replenished;
    queue = loadQueue();
  }
  const usable = countUsable(queue);
  details.autoTopicUsable = usable;
  const usage = readAutoTopicUsage(slotInfo.date);
  details.autoTopicProposalsToday = usage.count;
  details.autoTopicProposalLimit = config.caps.maxAutoTopicProposalsPerDay;
  const dailyInputTokens = readDailyCodexInputTokens(slotInfo.date, { timeZone: config.timezone });
  details.autoTopicDailyInputTokens = dailyInputTokens;
  details.autoTopicDailyInputTokenLimit = config.caps.autoTopicDailyInputTokenLimit;
  const topicDecision = shouldAutoPropose({ usable, usageCount: usage.count, dailyInputTokens, config });
  if (topicDecision.allowed) {
    try {
      details.autoTopicProposal = proposeTopicsAutomatically(runKey, slotInfo.date, config);
    } catch (error) {
      // 自动补题的账本或子进程异常不能中断内容心跳。
      recordStageFailure('propose-topics', 127, { runKey });
      details.autoTopicProposal = { ok: false, exit: 127, error: String(error.message ?? error).slice(0, 300) };
    }
    if (details.autoTopicProposal?.attempt) details.autoTopicProposalsToday = details.autoTopicProposal.attempt;
    if (details.autoTopicProposal?.skipped) details.autoTopicProposalSkipped = details.autoTopicProposal.skipped;
    // 即使 Codex 失败，也重新读队列并继续心跳。
    queue = loadQueue();
  } else {
    details.autoTopicProposalSkipped = topicDecision.reason;
  }
  const ready = queue.items.filter((item) => item.status === 'ready');
  details.ready = ready.length;
  details.candidates = countCandidates(queue);
  if (ready.length === 0) {
    if (!options.autoPromote) return finish(false, 'queue-empty');
    const result = promoteQualifiedCandidate(queue, {
      config,
      isPublished: (item) => existsSync(join(ROOT, 'data/editorial-guides', `${item.slug ?? item.toolSlug}.json`)),
    });
    if (result.item || result.reason === 'candidates-unqualified') saveQueue(queue);
    if (!result.item) return finish(false, result.reason);
    return finish(true, 'tick-due', { promoted: true, item: result.item });
  }
  const top = [...ready].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0];
  return finish(true, 'tick-due', { item: { id: top.id, slug: top.slug ?? top.toolSlug, type: top.type } });
}

try {
  process.exit(main());
} catch (error) {
  // 看守器自身出错时选择唤醒（宁可多花一次，也不静默停摆）
  try {
    writeFileSync(join(STATE_PATHS.dir, 'watchdog-error.json'), `${JSON.stringify({ at: new Date().toISOString(), error: String(error.stack ?? error) })}\n`);
  } catch {
    // ignore
  }
  console.error(`watchdog 出错：${error.message}`);
  process.exit(2);
}
