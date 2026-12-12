import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { alignBeforeFinalize, alignOrigin } from '../editorial/lib/git.mjs';

const tempDirs = [];
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'editorial-align-origin-'));
  tempDirs.push(dir);
  return dir;
}
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

test('alignOrigin fast-forwards local branch to origin and reports the count', async () => {
  const { spawnSync } = await import('node:child_process');
  const base = tempDir();
  const bare = join(base, 'remote.git');
  const local = join(base, 'local');
  const remoteWriter = join(base, 'writer');
  mkdirSync(local);
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };

  spawnSync('git', ['init', '--bare', bare], { encoding: 'utf8' });
  git(local, 'init', '-b', 'main');
  git(local, 'config', 'user.name', 'Test');
  git(local, 'config', 'user.email', 'test@example.invalid');
  git(local, 'remote', 'add', 'origin', bare);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(local, 'base.txt'), 'base\n');
  git(local, 'add', 'base.txt');
  git(local, 'commit', '-m', 'base');
  git(local, 'push', '-u', 'origin', 'main');
  const bareHead = spawnSync('git', ['--git-dir', bare, 'symbolic-ref', 'HEAD', 'refs/heads/main'], { encoding: 'utf8' });
  assert.equal(bareHead.status, 0, bareHead.stderr);
  git(base, 'clone', '--branch', 'main', bare, remoteWriter);
  git(remoteWriter, 'config', 'user.name', 'Test');
  git(remoteWriter, 'config', 'user.email', 'test@example.invalid');
  writeFileSync(join(remoteWriter, 'remote.txt'), 'remote advance\n');
  git(remoteWriter, 'add', 'remote.txt');
  git(remoteWriter, 'commit', '-m', 'remote advance');
  git(remoteWriter, 'push', 'origin', 'main');

  assert.equal(git(local, 'rev-parse', 'HEAD'), git(local, 'rev-parse', 'origin/main'));
  const aligned = alignOrigin('origin', 'main', local);
  assert.deepEqual(aligned, { remoteRef: 'origin/main', commits: 1 });
  assert.equal(git(local, 'rev-parse', 'HEAD'), git(local, 'rev-parse', 'origin/main'));
  writeFileSync(join(local, 'local-content.txt'), 'content\n');
  git(local, 'add', 'local-content.txt');
  git(local, 'commit', '-m', 'content');
  git(local, 'push', 'origin', 'main');
  assert.equal(git(remoteWriter, 'fetch', 'origin'), '');
  assert.equal(git(remoteWriter, 'rev-parse', 'origin/main'), git(local, 'rev-parse', 'HEAD'));
});

test('alignOrigin fails visibly when fetch fails', () => {
  assert.throws(() => alignOrigin('missing-remote', 'main', process.cwd()), /git fetch --quiet missing-remote main 失败/);
});

test('alignOrigin refuses divergence without creating a merge commit', async () => {
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync } = await import('node:fs');
  const base = tempDir();
  const bare = join(base, 'remote.git');
  const local = join(base, 'local');
  const remoteWriter = join(base, 'writer');
  mkdirSync(local);
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const setupBare = spawnSync('git', ['init', '--bare', bare], { encoding: 'utf8' });
  assert.equal(setupBare.status, 0, setupBare.stderr);
  git(local, 'init', '-b', 'main');
  git(local, 'config', 'user.name', 'Test');
  git(local, 'config', 'user.email', 'test@example.invalid');
  git(local, 'remote', 'add', 'origin', bare);
  writeFileSync(join(local, 'base.txt'), 'base\n');
  git(local, 'add', 'base.txt');
  git(local, 'commit', '-m', 'base');
  git(local, 'push', '-u', 'origin', 'main');
  const bareHead = spawnSync('git', ['--git-dir', bare, 'symbolic-ref', 'HEAD', 'refs/heads/main'], { encoding: 'utf8' });
  assert.equal(bareHead.status, 0, bareHead.stderr);
  git(base, 'clone', '--branch', 'main', bare, remoteWriter);
  git(remoteWriter, 'config', 'user.name', 'Test');
  git(remoteWriter, 'config', 'user.email', 'test@example.invalid');

  writeFileSync(join(local, 'local-only.txt'), 'local\n');
  git(local, 'add', 'local-only.txt');
  git(local, 'commit', '-m', 'local only');
  writeFileSync(join(remoteWriter, 'remote-only.txt'), 'remote\n');
  git(remoteWriter, 'add', 'remote-only.txt');
  git(remoteWriter, 'commit', '-m', 'remote only');
  git(remoteWriter, 'push', 'origin', 'main');

  const before = git(local, 'rev-parse', 'HEAD');
  assert.notEqual(before, git(local, 'rev-parse', 'origin/main'));
  assert.throws(
    () => alignOrigin('origin', 'main', local),
    /git merge --ff-only origin\/main 失败/,
  );
  assert.equal(git(local, 'rev-parse', 'HEAD'), before);
  assert.equal(git(local, 'rev-list', '--merges', 'HEAD'), '');
  assert.equal(git(local, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 2);
});

test('finalize starts alignment before maintenance and content commits', () => {
  const source = readFileSync(new URL('../editorial/tick-driver.mjs', import.meta.url), 'utf8');
  const finalizeStart = source.indexOf('function finalize(options)');
  const startAlign = source.indexOf("label: 'start'", finalizeStart);
  const maintenanceCommit = source.indexOf('pushMaintenanceCommits(runKey, config);', finalizeStart);
  const contentCommit = source.indexOf("spawnSync('git', ['commit'", finalizeStart);
  assert.notEqual(finalizeStart, -1);
  assert.notEqual(startAlign, -1);
  assert.ok(startAlign < maintenanceCommit, 'start alignment must precede maintenance commits');
  assert.ok(startAlign < contentCommit, 'start alignment must precede content commit');
});

test('finalize alignment records divergence failure and leaves HEAD unchanged', async () => {
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync } = await import('node:fs');
  const base = tempDir();
  const bare = join(base, 'remote.git');
  const local = join(base, 'local');
  const remoteWriter = join(base, 'writer');
  mkdirSync(local);
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const setup = spawnSync('git', ['init', '--bare', bare], { encoding: 'utf8' });
  assert.equal(setup.status, 0, setup.stderr);
  git(local, 'init', '-b', 'main');
  git(local, 'config', 'user.name', 'Test');
  git(local, 'config', 'user.email', 'test@example.invalid');
  git(local, 'remote', 'add', 'origin', bare);
  writeFileSync(join(local, 'base.txt'), 'base\n');
  git(local, 'add', 'base.txt');
  git(local, 'commit', '-m', 'base');
  git(local, 'push', '-u', 'origin', 'main');
  const setHead = spawnSync('git', ['--git-dir', bare, 'symbolic-ref', 'HEAD', 'refs/heads/main'], { encoding: 'utf8' });
  assert.equal(setHead.status, 0, setHead.stderr);
  git(base, 'clone', '--branch', 'main', bare, remoteWriter);
  git(remoteWriter, 'config', 'user.name', 'Test');
  git(remoteWriter, 'config', 'user.email', 'test@example.invalid');
  writeFileSync(join(local, 'local.txt'), 'local\n');
  git(local, 'add', 'local.txt');
  git(local, 'commit', '-m', 'local only');
  writeFileSync(join(remoteWriter, 'remote.txt'), 'remote\n');
  git(remoteWriter, 'add', 'remote.txt');
  git(remoteWriter, 'commit', '-m', 'remote only');
  git(remoteWriter, 'push', 'origin', 'main');

  const before = git(local, 'rev-parse', 'HEAD');
  const failures = [];
  const logs = [];
  const result = alignBeforeFinalize('origin', 'main', {
    runKey: 'test-run', label: 'start', cwd: local,
    log: (line) => logs.push(line),
    recordFailure: (...args) => failures.push(args),
  });
  assert.equal(result, null);
  assert.equal(git(local, 'rev-parse', 'HEAD'), before);
  assert.equal(git(local, 'rev-list', '--merges', 'HEAD'), '');
  assert.equal(failures.length, 1);
  assert.equal(failures[0][0], 'finalize-align-origin-start');
  assert.equal(failures[0][1], 1);
  assert.match(failures[0][2].detail, /git merge --ff-only origin\/main 失败/);
  assert.match(logs[0], /finalize align-origin start failed:/);
});
