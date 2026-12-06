/** Build one page row for the site-policy inventory. */
export function createIndexingInventoryPage({
  path,
  url,
  language,
  indexable,
  policyReason,
  canonical,
  metaRobots,
  breadcrumbTrails,
}) {
  return {
    path,
    url,
    language,
    indexable,
    policyReason,
    canonical,
    metaRobots,
    breadcrumbTrails,
  };
}

/** Describe the source of indexing data at the document level. */
export function createIndexingInventoryDocument(summary, inventory) {
  return {
    ...summary,
    googleIndex: {
      source: 'not-queried',
      note: '本文件由渲染产物生成，不查询 Google。收录状态的唯一权威来源是 Search Console。',
    },
    inventory,
  };
}
