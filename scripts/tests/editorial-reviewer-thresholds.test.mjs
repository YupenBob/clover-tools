import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib/build-config.mjs';

const reviewerPrompt = readFileSync(join(root, '.editorial/prompts/reviewer-zh.md'), 'utf8');
const config = JSON.parse(readFileSync(join(root, '.editorial/config.json'), 'utf8'));

const gate = config.translation.gate;
// 固定两位小数：String(0.80) 是 "0.8"，而 "0.8" 是 "0.85" 的子串，子串匹配会让断言永远为真。
const minConfidence = gate.minConfidence.toFixed(2);
const minConfidencePattern = new RegExp(`(?<![\\d.])${minConfidence.replace('.', '\\.')}(?![\\d])`);

/** 提示词里声明的 pass 线，例如「confidence ≥0.7」。 */
const passLine = (() => {
  const match = reviewerPrompt.match(/confidence\s*[≥>=]+\s*(0\.\d+)/);
  return match?.[1] ?? null;
})();

test('reviewer 提示词里的 pass 线写明了，且与翻译门槛是两个不同的数', () => {
  assert.ok(passLine, 'reviewer-zh.md 必须写出一条 confidence pass 线，例如 confidence ≥0.7');
  assert.notEqual(
    passLine,
    minConfidence,
    `pass 线 ${passLine} 与翻译门槛 ${minConfidence} 撞成一个数，说明有人把「可发布」和「可翻译」混为一谈`,
  );
});

test('reviewer 提示词里写明的翻译门槛与 config.translation.gate.minConfidence 一致', () => {
  assert.ok(
    minConfidencePattern.test(reviewerPrompt),
    `reviewer-zh.md 必须出现翻译门槛 ${minConfidence}（来自 config.translation.gate.minConfidence）；` +
      '改了 config 却不同步提示词，评审就会瞄错数字',
  );
});

test('reviewer 提示词给出 confidence 的四档锚点', () => {
  for (const anchor of ['0.90', '0.85', '0.75']) {
    assert.ok(
      reviewerPrompt.includes(anchor),
      `reviewer-zh.md 缺少 ${anchor} 这一档锚点；没有标尺的 confidence 会在门槛附近随机抖动`,
    );
  }
  assert.match(reviewerPrompt, /< ?0\.75/, 'reviewer-zh.md 缺少「< 0.75」这一档');
});
