import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATE_PATHS } from './paths.mjs';
import { zonedNow } from './state.mjs';

function usageFile() {
  return join(STATE_PATHS.dir, 'topics', 'auto-trigger-count.json');
}

export function readAutoTopicUsage(date) {
  if (!existsSync(usageFile())) return { date, count: 0 };
  let usage;
  try {
    usage = JSON.parse(readFileSync(usageFile(), 'utf8'));
  } catch {
    // Corrupt state must fail closed; resetting it could exceed the daily cost cap.
    return { date, count: Number.MAX_SAFE_INTEGER };
  }
  if (usage?.date !== date) return { date, count: 0 };
  if (Number.isInteger(usage.count) && usage.count >= 0) return usage;
  return { date, count: Number.MAX_SAFE_INTEGER };
}

/** Sum only Codex input tokens whose usage record was updated on the given site-local date. */
export function readDailyCodexInputTokens(date, { timeZone, usageDir = join(STATE_PATHS.dir, 'usage') } = {}) {
  if (!timeZone) throw new TypeError('timeZone is required');
  if (!existsSync(usageDir)) return 0;
  let total = 0;
  for (const name of readdirSync(usageDir)) {
    if (!name.endsWith('.codex.json')) continue;
    let record;
    try {
      record = JSON.parse(readFileSync(join(usageDir, name), 'utf8'));
    } catch {
      continue;
    }
    if (!record?.updatedAt || zonedNow(timeZone, new Date(record.updatedAt)).date !== date) continue;
    for (const attempt of Array.isArray(record.attempts) ? record.attempts : []) {
      const input = attempt?.usage?.input;
      if (Number.isFinite(input) && input > 0) total += input;
    }
  }
  return total;
}

/** Pure gate shared by watchdog and tests. Reasons are ordered by the first blocking gate. */
export function shouldAutoPropose({ usable, usageCount, dailyInputTokens, config }) {
  if (usable >= config.caps.autoTopicProposalsBelow) return { allowed: false, reason: 'usable-above-threshold' };
  if (usageCount >= config.caps.maxAutoTopicProposalsPerDay) return { allowed: false, reason: 'daily-limit-reached' };
  if (dailyInputTokens > config.caps.autoTopicDailyInputTokenLimit) return { allowed: false, reason: 'daily-input-token-limit' };
  return { allowed: true, reason: null };
}

/** Consume and persist one daily attempt before launching Codex, including failed attempts. */
export function consumeAutoTopicAttempt(date, limit) {
  const file = usageFile();
  const directory = join(STATE_PATHS.dir, 'topics');
  const lock = `${file}.lock`;
  mkdirSync(directory, { recursive: true });
  const deadline = Date.now() + 5000;
  while (true) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('等待自动选题预算锁超时，已跳过 Codex 调用');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }

  try {
    const usage = readAutoTopicUsage(date);
    if (usage.count >= limit) return { allowed: false, usage };
    usage.count += 1;
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(usage, null, 2)}\n`);
    renameSync(tmp, file);
    return { allowed: true, usage };
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
