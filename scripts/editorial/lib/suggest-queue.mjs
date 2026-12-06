import { normalizeForShingles } from './quality.mjs';

const TERMINAL_SLUG_STATUSES = new Set(['rejected', 'published', 'duplicate', 'failed', 'reverted']);

/** Reject duplicate suggestions while allowing rejected queue entries to be retried. */
export function planSuggestQueueAdds(queueItems, candidates) {
  const existing = Array.isArray(queueItems) ? queueItems : [];
  const known = new Set(existing.filter((item) => item.status !== 'rejected').map((item) => item.id));
  const knownQueries = new Set(
    existing
      .filter((item) => item.status !== 'rejected')
      .map((item) => normalizeForShingles(item.primaryQuery ?? '')),
  );
  const activeSlugs = new Set(
    existing
      .filter((item) => !TERMINAL_SLUG_STATUSES.has(item.status) && item.slug)
      .map((item) => item.slug),
  );
  const additions = [];
  let alreadyQueued = 0;
  let duplicate = 0;
  let slugConflict = 0;

  for (const candidate of candidates ?? []) {
    const query = normalizeForShingles(candidate.primaryQuery ?? '');
    if (known.has(candidate.id)) {
      alreadyQueued += 1;
      continue;
    }
    if (knownQueries.has(query)) {
      duplicate += 1;
      continue;
    }
    if (candidate.slug && activeSlugs.has(candidate.slug)) {
      slugConflict += 1;
      continue;
    }
    additions.push(candidate);
    known.add(candidate.id);
    knownQueries.add(query);
    if (candidate.slug) activeSlugs.add(candidate.slug);
  }

  return { additions, alreadyQueued, duplicate, slugConflict };
}
