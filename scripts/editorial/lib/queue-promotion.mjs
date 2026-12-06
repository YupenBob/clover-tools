import { precheckQueueItemSources } from './source-precheck.mjs';

/** 活跃候选已存在则不重复入队，否则复活匹配的 rejected 条目或追加新候选。 */
export function addOrReviveQueueCandidate(queue, candidate, { matchesActive, matchesRejected }) {
  const active = queue.items.find((item) => item.status !== 'rejected' && matchesActive(item, candidate));
  if (active) return { item: active, added: false, revived: false };
  const rejected = queue.items.find((item) => item.status === 'rejected' && matchesRejected(item, candidate));
  if (rejected) {
    const createdAt = rejected.createdAt;
    Object.assign(rejected, candidate, {
      id: rejected.id ?? candidate.id,
      status: 'candidate',
      createdAt: createdAt ?? candidate.createdAt,
      evidence: { ...(rejected.evidence ?? {}), ...(candidate.evidence ?? {}) },
    });
    delete rejected.rejectedReason;
    return { item: rejected, added: true, revived: true };
  }
  queue.items.push(candidate);
  return { item: candidate, added: true, revived: false };
}

/** 返回仍占用 slug 的队列项；被拒绝项可以补料重试。 */
export function getActiveQueueSlugs(queue) {
  return new Set((queue.items ?? []).filter((item) => item.status !== 'rejected').map((item) => String(item.slug ?? item.toolSlug ?? '')).filter(Boolean));
}

export function promoteQualifiedCandidate(queue, { config, isPublished = () => false, now = () => new Date().toISOString() }) {
  for (const item of queue.items.filter((entry) => entry.status === 'needs-sources' && entry.source === 'suggest')) {
    const sources = Array.isArray(item?.evidence?.sources) ? item.evidence.sources : Array.isArray(item?.sources) ? item.sources : [];
    if (sources.length === 0) {
      item.status = 'rejected';
      item.rejectedReason = 'zero-source-suggestion';
      item.updatedAt = now();
    }
  }
  const candidates = queue.items.filter((item) => item.status === 'candidate');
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
      const sources = Array.isArray(item?.evidence?.sources) ? item.evidence.sources : Array.isArray(item?.sources) ? item.sources : [];
      if (item.source === 'suggest' && sources.length === 0) {
        item.status = 'rejected';
        item.rejectedReason = 'zero-source-suggestion';
      } else {
        item.status = 'needs-sources';
        item.blockedReason = result.problems.join('；');
      }
      item.updatedAt = now();
    } else eligible.push(item);
  }
  eligible.sort((a, b) => (b.priority ?? b.score ?? 0) - (a.priority ?? a.score ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const top = eligible[0];
  if (!top) return { item: null, reason: unqualifiedCount > 0 ? 'candidates-unqualified' : 'queue-empty' };
  top.status = 'ready';
  top.promotedAt = now();
  top.promotedBy = 'watchdog';
  return { item: { id: top.id, slug: top.slug ?? top.toolSlug, toolSlug: top.toolSlug, type: top.type }, reason: null };
}
