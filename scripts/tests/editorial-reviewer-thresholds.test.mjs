import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib/build-config.mjs';

const PROMPT_REL = '.editorial/prompts/reviewer-zh.md';
const CONFIG_REL = '.editorial/config.json';

const reviewerPrompt = readFileSync(join(root, PROMPT_REL), 'utf8');
const config = JSON.parse(readFileSync(join(root, CONFIG_REL), 'utf8'));

const gate = config.translation.gate;
// 固定两位小数：String(0.80) 是 "0.8"，而 "0.8" 是 "0.85" 的子串，子串匹配会让断言永远为真。
const minConfidence = gate.minConfidence.toFixed(2);
const minConfidencePattern = new RegExp(`(?<![\\d.])${minConfidence.replace('.', '\\.')}(?![\\d])`);

/** 提示词里声明的 pass 线，例如「confidence ≥0.7」。 */
const passLine = (() => {
  const match = reviewerPrompt.match(/confidence\s*[≥>=]+\s*(0\.\d+)/);
  return match?.[1] ?? null;
})();

/** 找某个数字在提示词里第一次出现的行号，供报错信息给出可直接跳转的位置。 */
const lineOf = (needle) => {
  const index = reviewerPrompt.indexOf(needle);
  return index < 0 ? null : reviewerPrompt.slice(0, index).split('\n').length;
};

const promptRef = (needle) => {
  const line = lineOf(needle);
  return `${PROMPT_REL}${line ? `:${line}` : ''}`;
};

test('reviewer 提示词里的 pass 线写明了，且与翻译门槛是两个不同的数', () => {
  assert.ok(passLine, `${PROMPT_REL} 必须写出一条 confidence pass 线，例如 confidence ≥0.7`);
  assert.notEqual(
    passLine,
    minConfidence,
    `${CONFIG_REL} 的 translation.gate.minConfidence=${minConfidence} 与 ` +
      `${promptRef(`confidence ≥${passLine}`)} 的 pass 线 ${passLine} 撞成一个数：` +
      '「可发布」与「可翻译」是两个用途，混成一个数就没法分别调',
  );
});

test('reviewer 提示词里写明的翻译门槛与 config.translation.gate.minConfidence 一致', () => {
  assert.ok(
    minConfidencePattern.test(reviewerPrompt),
    `${CONFIG_REL} 的 translation.gate.minConfidence=${minConfidence}，但 ` +
      `${PROMPT_REL} 里找不到这个数；两处必须同时改，否则评审瞄的是另一个门槛`,
  );
});

test('reviewer 提示词给出 confidence 的四档锚点', () => {
  for (const anchor of ['0.90', '0.85', '0.75']) {
    assert.ok(
      reviewerPrompt.includes(anchor),
      `${PROMPT_REL} 缺少 ${anchor} 这一档锚点；没有标尺的 confidence 会在门槛附近随机抖动`,
    );
  }
  assert.match(reviewerPrompt, /< ?0\.75/, `${PROMPT_REL} 缺少「< 0.75」这一档`);
});
