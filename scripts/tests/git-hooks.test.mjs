import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, copyFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const hook = resolve('scripts/git-hooks/commit-msg');

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function setupRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'clover-commit-hook-'));
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.name', 'Hook Test');
  git(dir, 'config', 'user.email', 'hook-test@example.invalid');
  const hooks = join(dir, 'scripts/git-hooks');
  mkdirSync(hooks, { recursive: true });
  copyFileSync(hook, join(hooks, 'commit-msg'));
  git(dir, 'config', 'core.hooksPath', 'scripts/git-hooks');
  return dir;
}

function trackHook(dir) {
  git(dir, 'add', 'scripts/git-hooks/commit-msg');
  execFileSync('git', ['commit', '-m', 'chore: add tracked hook'], { cwd: dir, stdio: 'ignore' });
}

function commit(dir, message, { env, ...options } = {}) {
  execFileSync('git', ['commit', '--allow-empty', '-m', message], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, ...options });
  return execFileSync('git', ['show', '-s', '--format=%B', 'HEAD'], { cwd: dir, encoding: 'utf8', env });
}

test('commit-msg hook tags ordinary commits once and skips Merge messages', (t) => {
  const dir = setupRepo();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const ordinary = commit(dir, 'chore: first commit');
  assert.match(ordinary.trimEnd(), /\n\n\[clovertools\]$/);

  const alreadyTagged = commit(dir, 'chore: tagged\n\n[clovertools]');
  assert.equal(alreadyTagged.trimEnd(), 'chore: tagged\n\n[clovertools]');

  const merge = commit(dir, 'Merge branch topic');
  assert.equal(merge.trimEnd(), 'Merge branch topic');
});

test('worktree commits inherit core.hooksPath and run the hook', (t) => {
  const dir = setupRepo();
  const worktree = `${dir}-worktree`;
  t.after(() => {
    execFileSync('git', ['worktree', 'remove', '--force', worktree], { cwd: dir, stdio: 'ignore' });
    rmSync(dir, { recursive: true, force: true });
  });
  trackHook(dir);
  execFileSync('git', ['worktree', 'add', '-b', 'worker-test', worktree, 'HEAD'], { cwd: dir, stdio: 'ignore' });
  const message = commit(worktree, 'chore: worker worktree commit');
  assert.match(message.trimEnd(), /\n\n\[clovertools\]$/);
});

test('hook trims trailing blank lines without python3 from PATH', (t) => {
  const dir = setupRepo();
  const pathBin = join(dir, 'minimal-path');
  mkdirSync(pathBin);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  trackHook(dir);

  for (const name of ['git', 'awk', 'grep', 'sed', 'mv', 'bash']) {
    const executable = execFileSync('which', [name], { encoding: 'utf8' }).trim();
    symlinkSync(executable, join(pathBin, name));
  }
  assert.equal(existsSync(join(pathBin, 'python3')), false);

  const env = { ...process.env, PATH: pathBin };
  const messageFile = join(dir, 'message.txt');
  writeFileSync(messageFile, 'feat: x\n\nbody\n\n');
  execFileSync('git', ['commit', '--allow-empty', '--cleanup=verbatim', '-F', messageFile], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env });
  const message = execFileSync('git', ['show', '-s', '--format=%B', 'HEAD'], { cwd: dir, encoding: 'utf8', env });
  assert.equal(message.trimEnd(), 'feat: x\n\nbody\n\n[clovertools]');
});
