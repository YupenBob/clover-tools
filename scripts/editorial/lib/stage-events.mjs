import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { STATE_PATHS } from './paths.mjs';

export const EVENTS_FILE = join(STATE_PATHS.dir, 'watchdog', 'events.log');

/** Append one machine-readable record for a failed pipeline stage. */
const MAX_DETAIL_LENGTH = 2000;

export function recordStageFailure(stage, exitCode, { runKey = null, detail = null } = {}) {
  try {
    mkdirSync(dirname(EVENTS_FILE), { recursive: true });
    appendFileSync(EVENTS_FILE, `${JSON.stringify({
      at: new Date().toISOString(),
      event: 'stage-failure',
      stage,
      exitCode: Number.isInteger(exitCode) ? exitCode : 127,
      runKey,
      ...(detail ? { detail: String(detail).slice(0, MAX_DETAIL_LENGTH) } : {}),
    })}\n`);
  } catch {
    // A logging failure must not hide or replace the stage result.
  }
}

/** Persist captured deploy-verify output for later diagnosis. */
export function writeDeployVerifyLog(runKey, { code, out = '', err = '' }) {
  const file = join(STATE_PATHS.runs, runKey, 'deploy-verify.log');
  try {
    mkdirSync(dirname(file), { recursive: true });
    const content = `exitCode=${code}\nstdout:\n${String(out).slice(-MAX_DETAIL_LENGTH)}\nstderr:\n${String(err).slice(-MAX_DETAIL_LENGTH)}\n`;
    writeFileSync(file, content);
  } catch {
    // Preserve the pipeline result if diagnostic logging fails.
  }
  return file;
}

