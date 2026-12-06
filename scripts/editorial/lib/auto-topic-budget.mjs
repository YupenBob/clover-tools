import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATE_PATHS } from './paths.mjs';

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
