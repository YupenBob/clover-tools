#!/usr/bin/env node
/**
 * CloverTools severe-event watchdog.
 *
 * Runs every 10 minutes from systemd and only records a *digest* of abnormal
 * conditions: pipeline failures, paused pipeline, reverted deploys, main/origin
 * drift, failed deploy verification and the tool-count/queue mismatches. It
 * never publishes, never builds, never calls Codex and never touches the repo.
 *
 * Deliberately cheap: a few file reads, `git status` and one lightweight
 * `git ls-remote` request for the current main tip. A DSH reminder checks
 * `.editorial/watchdog/SEVERE.json` every few hours and only wakes the agent
 * (i.e. reports) when this file exists, which happens only when the abnormal
 * signature changes.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function detectMainDrift({ head, remoteTip, remoteTipError }) {
  if (remoteTipError || !remoteTip || head === remoteTip) return null;
  return { kind: 'main-drift', head: head.slice(0, 8), origin: remoteTip.slice(0, 8) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {

const REPO = process.env.CLOVERTOOLS_REPO ?? '/home/ubuntu/Clovertools';
const DIR = join(REPO, '.editorial/watchdog');
const STATE = join(DIR, 'state.json');
const SEVERE = join(DIR, 'SEVERE.json');
const EVENTS = join(DIR, 'events.log');
const RUNS = join(REPO, '.editorial/tool-runs');

mkdirSync(DIR, { recursive: true });

const events = [];
const read = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};
const tail = (path, lines = 40) => read(path).trimEnd().split('\n').slice(-lines).join('\n');
const git = (args) =>
  execFileSync('git', args, { cwd: REPO, encoding: 'utf8', timeout: 30000 }).trim();

// Three consecutive content-watchdog queue-empty decisions indicate a stalled
// topic pipeline. Ignore replenish records; only decision records have wake.
const contentDecisions = read(join(REPO, '.editorial/watchdog.log'))
  .split('\n')
  .filter(Boolean)
  .flatMap((line) => {
    try {
      const entry = JSON.parse(line);
      return typeof entry.wake === 'boolean' ? [entry] : [];
    } catch {
      return [];
    }
  });
const lastThreeContentDecisions = contentDecisions.slice(-3);
if (
  lastThreeContentDecisions.length === 3 &&
  lastThreeContentDecisions.every((entry) => entry.wake === false && entry.reason === 'queue-empty')
) {
  events.push({ kind: 'content-queue-empty', consecutive: 3, runKeys: lastThreeContentDecisions.map((entry) => entry.runKey) });
}

// 1. Paused pipeline (content or tools) — needs a decision before it resumes.
for (const [name, path] of [
  ['tool-pipeline', join(REPO, '.editorial/tool-pipeline/PAUSED')],
  ['content-pipeline', join(REPO, '.editorial/PAUSED')],
]) {
  const raw = read(path).trim();
  if (raw) {
    events.push({ kind: 'paused', scope: name, detail: raw.slice(0, 400) });
  }
}

// 2. Latest tool-pipeline run ended badly.
let latest = null;
try {
  const pointer = JSON.parse(read(join(RUNS, 'latest.json')) || '{}');
  if (pointer.runKey) {
    latest = JSON.parse(read(join(RUNS, pointer.runKey, 'run.json')) || '{}');
    latest.runKey = pointer.runKey;
  }
} catch {
  /* ignore malformed state */
}
if (latest) {
  const bad = ['failed', 'reverted', 'ci-failed', 'deploy-failed', 'stalled'];
  if (bad.includes(latest.status)) {
    events.push({
      kind: 'run-status',
      runKey: latest.runKey,
      status: latest.status,
      error: String(latest.error ?? '').split('\n')[0].slice(0, 300),
    });
  }
  const verifyStatus = latest.verify?.status;
  if (verifyStatus && ['reverted', 'ci-failed', 'deploy-failed', 'production-failed'].includes(verifyStatus)) {
    events.push({
      kind: 'verify',
      runKey: latest.runKey,
      status: verifyStatus,
      detail: String(latest.verify?.reason ?? '').slice(0, 200),
    });
  }
  const pending = latest.publish?.status === 'pushed' && (!latest.verify || latest.verify.status === 'pending');
  if (pending && Date.now() - new Date(latest.updatedAt ?? latest.finishedAt ?? 0).getTime() > 3 * 3600 * 1000) {
    events.push({ kind: 'verify-pending', runKey: latest.runKey, since: latest.updatedAt ?? latest.finishedAt });
  }
}

// 3. Log markers: only when the pipeline is unhealthy (a healthy pipeline's old
// lines are noise). Kept deliberately small: the run record already covers most
// failures.
let pipelineState = {};
try {
  pipelineState = JSON.parse(read(join(REPO, '.editorial/tool-pipeline/state.json')) || '{}');
} catch {
  /* a missing or broken state file is not a healthy signal */
}
const healthy =
  Number(pipelineState.consecutiveFailures ?? 0) === 0 &&
  ['published', 'verified'].includes(String(pipelineState.lastRun?.status ?? ''));
const recentBlocks = (path) =>
  tail(join(RUNS, path), 200)
    .split(/(?=^=== [a-z-]+ start )/m)
    .filter((block) => {
      const startedAt = Date.parse(/=== [a-z-]+ start (\S+)/.exec(block)?.[1] ?? '');
      return Number.isFinite(startedAt) && Date.now() - startedAt < 6 * 3600 * 1000;
    });
if (!healthy) {
  const watchdogLog = recentBlocks('watchdog.log').join('\n');
  for (const marker of ['giving up after 12 attempts']) {
    if (watchdogLog.includes(marker)) events.push({ kind: 'watchdog', detail: marker });
  }
  const verifyLater = recentBlocks('verify-later.log').join('\n');
  if (/verify-later (failed|still pending)/.test(verifyLater)) {
    const line = verifyLater.split('\n').filter((entry) => /verify-later (failed|still pending)/.test(entry)).pop();
    events.push({ kind: 'verify-later', detail: line.slice(0, 200) });
  }
}

// 4. Repo hygiene: the content pipeline legitimately dirties main for minutes at
// a time, so only a condition that persists for two hours is worth waking anyone.
const previousState = (() => {
  try {
    return JSON.parse(read(STATE) || '{}');
  } catch {
    return {};
  }
})();
const persistent = previousState.persistent ?? {};
const nextPersistent = {};
const observe = (key, active) => {
  if (!active) return;
  const firstSeen = persistent[key] ?? Date.now();
  nextPersistent[key] = firstSeen;
  if (Date.now() - firstSeen >= 2 * 3600 * 1000) return firstSeen;
  return null;
};
try {
  const status = git(['status', '--porcelain']);
  const dirtySince = observe('main-dirty', Boolean(status));
  if (dirtySince) events.push({ kind: 'main-dirty', detail: status.split('\n').slice(0, 5).join(' | '), sinceMinutes: Math.round((Date.now() - dirtySince) / 60000) });
  const head = git(['rev-parse', 'HEAD']);
  let remoteTip = null;
  let remoteTipError = null;
  try {
    const remote = git(['ls-remote', 'origin', 'refs/heads/main']);
    remoteTip = remote.split('\t')[0] || null;
    if (!remoteTip) remoteTipError = new Error('origin/main tip was not returned');
  } catch (error) {
    remoteTipError = error;
  }
  const drift = detectMainDrift({ head, remoteTip, remoteTipError });
  const driftSince = observe('main-drift', Boolean(drift));
  if (drift && driftSince) {
    events.push({ ...drift, sinceMinutes: Math.round((Date.now() - driftSince) / 60000) });
  }
} catch (error) {
  events.push({ kind: 'git-error', detail: String(error.message).slice(0, 200) });
}

// 5. Disk headroom for builds.
try {
  const stats = statfsSync(REPO);
  const freeGb = (stats.bavail * stats.bsize) / 1024 ** 3;
  if (freeGb < 5) events.push({ kind: 'disk', freeGb: Number(freeGb.toFixed(1)) });
} catch {
  /* ignore */
}

const signature = createHash('sha256').update(JSON.stringify(events)).digest('hex');
const previous = (() => {
  try {
    return JSON.parse(read(STATE) || '{}');
  } catch {
    return {};
  }
})();

const record = { signature, at: new Date().toISOString(), events, persistent: nextPersistent };
writeFileSync(STATE, `${JSON.stringify(record, null, 2)}\n`);

if (!events.length) {
  if (existsSync(SEVERE)) rmSync(SEVERE, { force: true });
  process.exit(0);
}

// Only report a change of the abnormal signature; a still-broken pipeline does
// not wake anyone again until its symptoms change.
if (previous.signature === signature && existsSync(SEVERE)) {
  process.exit(0);
}

writeFileSync(
  SEVERE,
  `${JSON.stringify({ at: record.at, signature, events }, null, 2)}\n`,
);
writeFileSync(
  EVENTS,
  `${read(EVENTS)}${record.at} ${JSON.stringify(events)}\n`.slice(-20000),
);
}
