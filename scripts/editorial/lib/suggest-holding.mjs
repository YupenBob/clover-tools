import { precheckQueueItemSources } from './source-precheck.mjs';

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
