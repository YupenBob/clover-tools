import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const finishRun = join(repoRoot, 'scripts/editorial/finish-run.mjs');

for (const status of ['published', 'local-commit', 'failed']) {
  test(`finish-run ${status} handles a stale escalate.json correctly`, () => {
    const stateDir = mkdtempSync(join(tmpdir(), `editorial-finish-${status}-`));
    try {
      const runKey = '2026-12-10T06';
      const runDir = join(stateDir, 'runs', runKey);
      mkdirSync(runDir, { recursive: true });
      writeFileSync(join(runDir, 'escalate.json'), '{"reason":"stale"}\n');
      const result = spawnSync(process.execPath, [finishRun, '--run', runKey, '--status', status], {
        cwd: repoRoot,
        env: { ...process.env, DSH_EDITORIAL_STATE_DIR: stateDir },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.equal(existsSync(join(runDir, 'escalate.json')), status !== 'published');
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });
}
