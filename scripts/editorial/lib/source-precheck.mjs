/** Queue-independent source checks shared by watchdog promotion and tick drafting. */
import { isPrimarySource, inspectSourceUrl } from './quality.mjs';

/** URL identity used for source deduplication: same document regardless of query or fragment. */
export function documentKey(value) {
  try {
    const url = new URL(String(value ?? ''));
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function precheckQueueItemSources(item, config) {
  const problems = [];
  const sources = Array.isArray(item?.evidence?.sources)
    ? item.evidence.sources
    : Array.isArray(item?.sources) ? item.sources : [];
  const minSources = config?.quality?.minSources;
  const maxSources = config?.quality?.maxSources;
  const minPrimarySources = config?.caps?.minPrimarySourcesPerCandidate;

  if (sources.length < minSources) problems.push(`来源数量 ${sources.length} 少于下限 ${minSources}`);
  if (sources.length > maxSources) problems.push(`来源数量 ${sources.length} 超过上限 ${maxSources}`);

  const primaryUrls = new Set();
  const primaryDomains = new Set();
  const canonicalUrls = new Set();
  for (const source of sources) {
    const result = inspectSourceUrl(source?.url);
    for (const issue of result.problems) problems.push(`${issue}：${source?.url ?? '(缺失)'}`);
    if (!result.url) continue;
    if (isPrimarySource(result.url.href)) {
      primaryUrls.add(documentKey(result.url.href));
      primaryDomains.add(result.url.hostname.toLowerCase());
    }
    canonicalUrls.add(result.url.href);
  }
  if (primaryUrls.size < minPrimarySources) {
    const domains = [...primaryDomains].sort();
    problems.push(`一手来源 ${primaryUrls.size} 条，要求 ≥${minPrimarySources}（实际一手域名：${domains.length ? domains.join('、') : '无'}）`);
  }

  if (item?.source === 'codex-topics' && item.evidence?.primarySource) {
    const declared = inspectSourceUrl(item.evidence.primarySource);
    if (!declared.url || !canonicalUrls.has(declared.url.href)) problems.push('primarySource 必须同时列在 sources 中');
  }
  return { ok: problems.length === 0, problems };
}
