import { PRIMARY_SOURCE_DOMAINS } from './quality.mjs';

const SOURCE_BLOCKLIST = /(^|\.)(csdn\.net|juejin\.cn|zhihu\.com|cnblogs\.com|segmentfault\.com|jianshu\.com|medium\.com|dev\.to|stackoverflow\.com|w3schools\.com|runoob\.com|yiibai\.com|tutorialspoint\.com|geeksforgeeks\.org|baijiahao\.baidu\.com|toutiao\.com|sohu\.com|163\.com|qq\.com)$/i;

export function validateTopic(topic, { guideSlugs, toolSlugs, queueSlugs }) {
  const problems = [];
  const slug = String(topic.slug ?? '');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) problems.push('slug 不是 kebab-case ASCII');
  if (slug.length < 8 || slug.length > 60) problems.push('slug 长度需 8–60');
  if (guideSlugs.has(slug)) problems.push(`slug 与已发布文章冲突（${slug}）`);
  if (queueSlugs.has(slug)) problems.push('slug 与队列已有项冲突');

  const title = String(topic.title ?? '');
  if (title.length < 6 || title.length > 45) problems.push('title 长度需 6–45');
  if (/全面解析|详解|指南大全|一文读懂|带你/.test(title)) problems.push('title 含填充词/模板词');
  const query = String(topic.primaryQuery ?? '');
  if (query.length < 4 || query.length > 40) problems.push('primaryQuery 长度需 4–40');
  const related = Array.isArray(topic.relatedToolSlugs) ? topic.relatedToolSlugs : [];
  if (related.length === 0) problems.push('缺少 relatedToolSlugs');
  for (const tool of related) if (!toolSlugs.has(tool)) problems.push(`relatedToolSlug 不存在：${tool}`);

  const sources = Array.isArray(topic.sources) ? topic.sources : [];
  let primarySource;
  try {
    primarySource = new URL(String(topic.primarySource ?? ''));
    if (primarySource.protocol !== 'https:' || !PRIMARY_SOURCE_DOMAINS.some((domain) => primarySource.hostname === domain || primarySource.hostname.endsWith(`.${domain}`))) {
      problems.push('primarySource 必须是 HTTPS 且域名需在一手来源白名单内');
    }
    if (!sources.some((source) => {
      try { return new URL(String(source?.url ?? '')).href === primarySource.href; } catch { return false; }
    })) problems.push('primarySource 必须同时列在 sources 中');
  } catch {
    problems.push('缺少合法的 primarySource HTTPS URL');
  }
  if (sources.length < 2) problems.push('来源少于 2 条');
  const hosts = new Set();
  for (const source of sources) {
    let url;
    try { url = new URL(String(source.url ?? '')); } catch {
      problems.push(`来源 URL 不合法：${source.url}`);
      continue;
    }
    if (url.protocol !== 'https:') problems.push(`来源不是 https：${source.url}`);
    if (SOURCE_BLOCKLIST.test(url.hostname)) problems.push(`来源属于博客/教程站，不予采用：${url.hostname}`);
    // gov.cn 的镜像跳板与官方子域归为同一来源方，避免把 big5.www.gov.cn 和 www.gov.cn 当成独立来源。
    hosts.add(url.hostname === 'gov.cn' || url.hostname.endsWith('.gov.cn') ? 'gov.cn' : url.hostname);
    if (!String(source.whyAuthoritative ?? '').trim()) problems.push(`来源缺少权威性说明：${source.url}`);
  }
  if (sources.length >= 2 && hosts.size < 2) problems.push('来源集中在同一域名（需 ≥2 个独立来源）');
  if (!['low', 'medium'].includes(topic.overlapRisk)) problems.push('overlapRisk 必须是 low/medium');
  if (!String(topic.closestExistingSlug ?? '').trim()) problems.push('缺少 closestExistingSlug');
  else if (!guideSlugs.has(String(topic.closestExistingSlug))) problems.push(`closestExistingSlug 不存在：${topic.closestExistingSlug}`);
  if (!String(topic.whyIncremental ?? '').trim()) problems.push('缺少 whyIncremental');
  if (Number(topic.estimatedCjk ?? 0) < 2000) problems.push('estimatedCjk 低于 2000');
  if (!String(topic.screenshotPlan ?? '').trim()) problems.push('缺少 screenshotPlan');
  if (!['开发实用', '日常实用', '接口排错', '趣味工具'].includes(String(topic.category ?? ''))) problems.push(`category 不合法：${topic.category}`);
  return problems;
}
