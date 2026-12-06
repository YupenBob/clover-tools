import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { STATE_PATHS } from './paths.mjs';

export const EVENTS_FILE = join(STATE_PATHS.dir, 'watchdog', 'events.log');

/** Append one machine-readable record for a failed pipeline stage. */
export function recordStageFailure(stage, exitCode, { runKey = null } = {}) {
  try {
    mkdirSync(dirname(EVENTS_FILE), { recursive: true });
    appendFileSync(EVENTS_FILE, `${JSON.stringify({
      at: new Date().toISOString(),
      event: 'stage-failure',
      stage,
      exitCode: Number.isInteger(exitCode) ? exitCode : 127,
      runKey,
    })}\n`);
  } catch {
    // A logging failure must not hide or replace the stage result.
  }
}

