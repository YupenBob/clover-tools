import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIndexingInventoryDocument,
  createIndexingInventoryPage,
} from '../lib/indexing-inventory.mjs';

test('indexing inventory marks Google data as not queried at document level', () => {
  const page = createIndexingInventoryPage({
    path: '/',
    url: 'https://example.test/',
    language: 'zh-CN',
    indexable: true,
    policyReason: 'eligible-by-site-policy',
    canonical: 'https://example.test/',
    metaRobots: 'index,follow',
    breadcrumbTrails: 0,
  });
  const document = createIndexingInventoryDocument({ pages: 1 }, [page]);

  assert.equal(Object.hasOwn(page, 'googleIndexStatus'), false);
  assert.deepEqual(document.googleIndex, {
    source: 'not-queried',
    note: '本文件由渲染产物生成，不查询 Google。收录状态的唯一权威来源是 Search Console。',
  });
});
