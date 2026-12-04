/** Queue-independent source checks shared by watchdog promotion and tick drafting. */
import { isPrimarySource, inspectSourceUrl } from './quality.mjs';

export function precheckQueueItemSources(item, config) {
  const problems = [];
  const sources = Array.isArray(item?.evidence?.sources)
    ? item.evidence.sources
    : Array.isArray(item?.sources) ? item.sources : [];
  const minSources = config?.quality?.minSources;
  const maxSources = config?.quality?.maxSources;

  if (sources.length < minSources) problems.push(`来源数量 ${sources.length} 少于下限 ${minSources}`);
  if (sources.length > maxSources) problems.push(`来源数量 ${sources.length} 超过上限 ${maxSources}`);

  let primaryCount = 0;
  const canonicalUrls = new Set();
  for (const source of sources) {
    const result = inspectSourceUrl(source?.url);
    for (const issue of result.problems) problems.push(`${issue}：${source?.url ?? '(缺失)'}`);
    if (!result.url) continue;
    if (isPrimarySource(result.url.href)) primaryCount += 1;
    canonicalUrls.add(result.url.href);
  }
  if (primaryCount === 0) problems.push('至少需要 1 条命中 PRIMARY_SOURCE_DOMAINS 的一手来源');

  if (item?.source === 'codex-topics' && item.evidence?.primarySource) {
    const declared = inspectSourceUrl(item.evidence.primarySource);
    if (!declared.url || !canonicalUrls.has(declared.url.href)) problems.push('primarySource 必须同时列在 sources 中');
  }
  return { ok: problems.length === 0, problems };
}
