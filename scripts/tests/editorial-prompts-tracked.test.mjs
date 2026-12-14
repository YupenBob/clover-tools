import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib/build-config.mjs';

const PROMPTS_DIR = join(root, '.editorial/prompts');

/**
 * `.editorial/` 被 .gitignore 整体忽略，所以新增提示词不会出现在 git status 里，
 * 很容易加了一个新提示词却忘了 `git add -f`——那份规则就永远不进版本控制，
 * 「为什么这几篇没过」也就永远查不到当时用的是哪版提示词。
 */
const onDisk = readdirSync(PROMPTS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
  .sort();

const tracked = (() => {
  try {
    return execFileSync('git', ['ls-files', '.editorial/prompts'], { cwd: root, encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((path) => path.slice('.editorial/prompts/'.length))
      .sort();
  } catch {
    // 没有 git（例如发布产物环境）时跳过这条检查，不让它变成假红。
    return null;
  }
})();

test('.editorial/prompts 下每个提示词都纳入了版本控制', { skip: tracked === null ? 'no git available' : false }, () => {
  const untracked = onDisk.filter((name) => !tracked.includes(name));
  assert.deepEqual(
    untracked,
    [],
    `这些提示词在磁盘上但未纳入版本控制：${untracked.join(', ')}；` +
      '`.editorial/` 被 gitignore，必须 `git add -f .editorial/prompts/<name>`',
  );
});

test('纳入版本控制的提示词没有在磁盘上缺失', { skip: tracked === null ? 'no git available' : false }, () => {
  const missing = tracked.filter((name) => !onDisk.includes(name));
  assert.deepEqual(missing, [], `这些提示词在版本控制里但磁盘上已不存在：${missing.join(', ')}`);
});
