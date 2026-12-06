import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATE_PATHS } from './paths.mjs';
import { precheckQueueItemSources } from './source-precheck.mjs';

const HOLDING_FILE = join(STATE_PATHS.dir, 'suggest-holding.json');

export function loadSuggestHolding() {
  if (!existsSync(HOLDING_FILE)) return { version: 1, items: [] };
  try {
    const holding = JSON.parse(readFileSync(HOLDING_FILE, 'utf8'));
    return holding && Array.isArray(holding.items) ? holding : { version: 1, items: [] };
  } catch {
    return { version: 1, items: [] };
  }
}

export function saveSuggestHolding(holding) {
  mkdirSync(STATE_PATHS.dir, { recursive: true, mode: 0o700 });
  const temporary = `${HOLDING_FILE}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(holding, null, 2)}\n`);
  renameSync(temporary, HOLDING_FILE);
}

/** Split suggestion candidates by the same source gate used before queue promotion. */
export function partitionSuggestCandidates(candidates, config) {
  const accepted = [];
  const holding = [];
  for (const candidate of candidates ?? []) {
    const check = precheckQueueItemSources(candidate, config);
    if (check.ok) accepted.push(candidate);
    else {
      holding.push({
        ...candidate,
        heldAt: candidate.heldAt ?? new Date().toISOString(),
        holdingReason: 'source-discovery-not-connected',
        sourcePrecheckProblems: check.problems,
      });
    }
  }
  return { accepted, holding };
}
