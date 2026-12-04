import { precheckQueueItemSources } from './source-precheck.mjs';

export function promoteQualifiedCandidate(queue, { config, isPublished = () => false, now = () => new Date().toISOString() }) {
  const candidates = queue.items.filter((item) => item.status === 'candidate' && !item.runId);
  // 升级任务（upgrade-guide）本就是原地改写同 slug 的已发布文章：apply-draft 保留 URL 与首发日期，
  // verify-article 要求正文确有改动。若把它一并判重，整条升级队列会永远进不了 ready（与 tick-prepare
  // 的判重条件不一致，2026-12-02 ~ 12-04 的队列空转即由此而来）。
  for (const item of candidates.filter((entry) => entry.type !== 'upgrade-guide' && isPublished(entry))) {
    item.status = 'duplicate';
    item.duplicate = true;
    item.duplicateReason = '同 slug 已有已发布指南';
    item.updatedAt = now();
  }
  const eligible = [];
  let unqualifiedCount = 0;
  const upgradeable = (entry) => entry.type === 'upgrade-guide' || !isPublished(entry);
  for (const item of candidates.filter((entry) => entry.status === 'candidate' && upgradeable(entry))) {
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
