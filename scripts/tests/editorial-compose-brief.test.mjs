import test from 'node:test';
import assert from 'node:assert/strict';
import { composeBrief } from '../editorial/tick-driver.mjs';

test('brief 单独列出 2000 字截断之后的候选一手来源', () => {
  const lateUrl = 'https://www.unicode.org/charts/';
  const item = {
    evidence: {
      filler: '长证据'.repeat(800),
      sources: [{ url: lateUrl }],
      primarySource: lateUrl,
    },
  };
  const truncatedEvidence = JSON.stringify(item.evidence, null, 2).slice(0, 2000);
  assert.equal(truncatedEvidence.includes(lateUrl), false, '构造数据应让 URL 落在旧实现的截断范围之后');

  const brief = composeBrief(item, 'test-topic');
  assert.ok(brief.includes(`- ${lateUrl}`), '候选一手来源 URL 必须绕过 evidence JSON 截断列出');
  assert.match(brief, /## 候选的一手来源（必须全部保留在文章 sources 中）/);
  assert.equal(brief.match(/https:\/\/www\.unicode\.org\/charts\//g)?.length, 1, 'sources 与 primarySource 按文档键去重');
});

test('候选没有一手来源时 brief 明示候选未提供且不抛错', () => {
  const item = { evidence: { sources: [{ url: 'https://example.com/article' }] } };
  assert.doesNotThrow(() => composeBrief(item, 'test-topic'));
  assert.match(composeBrief(item, 'test-topic'), /（候选未提供一手来源）/);
});
