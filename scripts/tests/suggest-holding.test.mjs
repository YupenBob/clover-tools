import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const stateDir = mkdtempSync(join(tmpdir(), 'clover-suggest-holding-test-'));
process.env.DSH_EDITORIAL_STATE_DIR = stateDir;

const { DEFAULT_CONFIG } = await import('../editorial/lib/config.mjs');
const { loadSuggestHolding, partitionSuggestCandidates, saveSuggestHolding } = await import('../editorial/lib/suggest-holding.mjs');
const { planSuggestQueueAdds } = await import('../editorial/lib/suggest-queue.mjs');

const SOURCES = [
  { url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/500' },
  { url: 'https://www.rfc-editor.org/rfc/rfc9110.html' },
  { url: 'https://nodejs.org/api/http.html' },
];

test('rejected 同源记录可重试入队，且同 slug 只有一条活跃记录', () => {
  const rejected = {
    id: 'suggest-api-500',
    status: 'rejected',
    primaryQuery: 'api报错500',
    slug: 'http-status-500',
  };
  const suggestion = {
    id: rejected.id,
    status: 'candidate',
    primaryQuery: rejected.primaryQuery,
    slug: rejected.slug,
    evidence: { sources: SOURCES },
  };
  const partition = partitionSuggestCandidates([suggestion], DEFAULT_CONFIG);
  assert.equal(partition.holding.length, 0);
  const admission = planSuggestQueueAdds([rejected], partition.accepted);
  assert.deepEqual(admission.additions.map((item) => item.id), [suggestion.id]);

  const activeQueue = [...[rejected], ...admission.additions];
  const activeForSlug = activeQueue.filter((item) => item.slug === suggestion.slug && item.status !== 'rejected');
  assert.equal(activeForSlug.length, 1);
});

test('同 slug 已有活跃记录时拒绝追加第二条', () => {
  const active = { id: 'existing', status: 'ready', primaryQuery: 'old topic', slug: 'http-status-500' };
  const suggestion = { id: 'new', status: 'candidate', primaryQuery: 'new topic', slug: 'http-status-500' };
  const admission = planSuggestQueueAdds([active], [suggestion]);
  assert.deepEqual(admission.additions, []);
  assert.equal(admission.slugConflict, 1);
});

test('holding 文件在 DSH_EDITORIAL_STATE_DIR 下读写，保留完整候选和预检原因', () => {
  const [held] = partitionSuggestCandidates([
    { id: 'no-sources', status: 'candidate', primaryQuery: 'missing evidence', evidence: { rows: [] } },
  ], DEFAULT_CONFIG).holding;
  saveSuggestHolding({ version: 1, items: [held] });
  const stored = loadSuggestHolding();
  assert.equal(stored.items[0].id, 'no-sources');
  assert.equal(stored.items[0].holdingReason, 'source-discovery-not-connected');
  assert.match(stored.items[0].sourcePrecheckProblems.join(' '), /来源数量 0/);
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'suggest-holding.json'), 'utf8')).items.length, 1);
  rmSync(stateDir, { recursive: true, force: true });
});
