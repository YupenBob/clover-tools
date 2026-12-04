import { precheckQueueItemSources } from './source-precheck.mjs';

export function promoteQualifiedCandidate(queue, { config, isPublished = () => false, now = () => new Date().toISOString() }) {
  const candidates = queue.items.filter((item) => item.status === 'candidate' && !item.runId);
  for (const item of candidates.filter(isPublished)) {
    item.status = 'duplicate';
    item.duplicate = true;
    item.duplicateReason = '同 slug 已有已发布指南';
    item.updatedAt = now();
  }
  const eligible = [];
  let unqualifiedCount = 0;
  for (const item of candidates.filter((entry) => entry.status === 'candidate' && !isPublished(entry))) {
    const result = precheckQueueItemSources(item, config);
    if (!result.ok) {
      unqualifiedCount += 1;
      item.status = 'needs-sources';
      item.blockedReason = result.problems.join('；');
      item.updatedAt = now();
    } else eligible.push(item);
  }
  eligible.sort((a, b) => (b.priority ?? b.score ?? 0) - (a.priority ?? a.score ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const top = eligible[0];
  const needsSources = queue.items.some((item) => item.status === 'needs-sources');
  if (!top) return { item: null, reason: unqualifiedCount > 0 || needsSources ? 'candidates-unqualified' : 'queue-empty' };
  top.status = 'ready';
  top.promotedAt = now();
  top.promotedBy = 'watchdog';
  return { item: { id: top.id, slug: top.slug ?? top.toolSlug, toolSlug: top.toolSlug, type: top.type }, reason: null };
}
