import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { alignOrigin } from '../editorial/lib/git.mjs';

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
