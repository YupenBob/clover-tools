import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url);
const stateDir = mkdtempSync(join(tmpdir(), 'clover-deploy-verify-'));
process.env.DSH_EDITORIAL_STATE_DIR = stateDir;
const events = await import('../editorial/lib/stage-events.mjs');

test('deploy-verify exceptions use exit 4, distinct from production validation exit 2', () => {
  const missing = spawnSync(process.execPath, ['scripts/editorial/deploy-verify.mjs', '--run', 'missing-run'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, DSH_EDITORIAL_STATE_DIR: join(stateDir, 'exception') },
  });
  assert.equal(missing.status, 4);

  const fixtureState = join(stateDir, 'production-failure');
  mkdirSync(join(fixtureState, 'runs'), { recursive: true });
  const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(fixtureState, 'runs', 'validation.json'), JSON.stringify({ slug: 'fixture-guide', push: { sha } }));
  const preload = `globalThis.fetch = async (url) => String(url).includes('api.github.com') ? new Response(JSON.stringify({workflow_runs:[{head_sha:'${sha}',name:'Quality',status:'completed',conclusion:'success',html_url:'https://example.test/run'}]}), {status:200}) : new Response('<html>invalid</html>', {status:200});`;
  const dataUrl = `data:text/javascript,${encodeURIComponent(preload)}`;
  const failed = spawnSync(process.execPath, ['--import', dataUrl, 'scripts/editorial/deploy-verify.mjs', '--run', 'validation'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, DSH_EDITORIAL_STATE_DIR: fixtureState, GITHUB_TOKEN: 'fixture' },
  });
  assert.equal(failed.status, 2);
  rmSync(fixtureState, { recursive: true, force: true });
});

test('nonzero deploy output is written under the isolated run directory, including stderr', () => {
  const file = events.writeDeployVerifyLog('fixture', { code: 4, out: 'captured stdout', err: 'fixture stderr detail' });
  assert.match(readFileSync(file, 'utf8'), /fixture stderr detail/);
});

test('stage failure events support optional detail and remain valid without it', () => {
  events.recordStageFailure('deploy-verify', 4, { runKey: 'fixture', detail: 'network exploded' });
  events.recordStageFailure('legacy-stage', 2, { runKey: 'fixture' });
  const lines = readFileSync(join(stateDir, 'watchdog', 'events.log'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(lines[0].detail, 'network exploded');
  assert.equal(lines[1].stage, 'legacy-stage');
  assert.equal(Object.hasOwn(lines[1], 'detail'), false);
});

test.after(() => rmSync(stateDir, { recursive: true, force: true }));
