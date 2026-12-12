import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MODES, clientPoint, createSimulation, describeRatio, exportDimensions, hexOf, luminanceRatio,
  normalizeHex, parseCoordinate, planDimensions, samplePoint, simulateImage, simulateRgb,
} from '../../src/lib/color-blindness.ts';
import { simulateColor } from '../../src/lib/wcag-contrast.ts';

const pixels = (...values) => Uint8ClampedArray.from(values);
const red = [255, 0, 0];
const green = [0, 255, 0];

test('规范化短 HEX 与无前缀 HEX', () => {
  assert.deepEqual(normalizeHex(' #aBc '), { ok: true, hex: '#AABBCC', rgb: [170, 187, 204] });
  assert.deepEqual(normalizeHex('fF0010'), { ok: true, hex: '#FF0010', rgb: [255, 0, 16] });
  assert.equal(normalizeHex(' '.repeat(61) + '123').hex, '#112233');
});

test('拒绝空值、非法格式和超长文本', () => {
  for (const [raw, error] of [
    [' \t\n', 'hexEmpty'], ['#12', 'hexInvalid'], ['#GG0000', 'hexInvalid'],
    ['#1234', 'hexInvalid'], ['red', 'hexInvalid'], ['0'.repeat(65), 'hexLength'],
  ]) assert.deepEqual(normalizeHex(raw), { ok: false, error });
});

test('红绿原色的三组固定向量与 WCAG 工具一致', () => {
  const expected = [
    ['#6D5F00', '#FFE500'],
    ['#A39000', '#EFD63A'],
    ['#FF000F', '#00F7D9'],
  ];
  for (const [index, mode] of MODES.entries()) {
    assert.deepEqual([red, green].map(rgb => hexOf(simulateRgb(rgb, mode))), expected[index]);
    for (const r of [0, 63, 127, 191, 255]) for (const g of [0, 63, 127, 191, 255]) for (const b of [0, 63, 127, 191, 255]) {
      const input = { width: 1, height: 1, data: pixels(r, g, b, 255) };
      const image = simulateImage(input, mode, 'white');
      const rgba = [r, g, b];
      const expectedHex = simulateColor(rgba.map(channel => channel / 255), mode);
      assert.equal(hexOf(simulateRgb(rgba, mode)), expectedHex);
      assert.equal(hexOf(samplePoint(image, { x: 0, y: 0 }).simulated), expectedHex);
    }
  }
});

test('黑白端点和缓冲边界', () => {
  const data = pixels(0, 0, 0, 255, 255, 255, 255, 255);
  for (const mode of MODES) {
    const result = simulateImage({ data, width: 2, height: 1 }, mode, 'black');
    assert.deepEqual(result.original, pixels(0, 0, 0, 255, 255, 255, 255, 255));
    assert.deepEqual(result.simulated, pixels(0, 0, 0, 255, 255, 255, 255, 255));
    assert.notEqual(result.original.buffer, data.buffer);
  }
  for (const [width, height] of [[0, 1], [2, 1.5], [1, 1], [2049, 1], [2000, 1001], [Infinity, 1]]) {
    assert.equal(createSimulation({ data, width, height }, 'deutan', 'white'), null);
  }
  assert.deepEqual(data, pixels(0, 0, 0, 255, 255, 255, 255, 255));
});

test('透明像素、半透明像素与分批处理', () => {
  const data = pixels(12, 34, 56, 0, 255, 0, 0, 128);
  const image = { width: 2, height: 1, data };
  const job = createSimulation(image, 'deutan', 'white');
  assert.equal(job.step(1), false);
  assert.equal(job.step(1), true);
  assert.deepEqual(job.result.original, pixels(255, 255, 255, 255, 255, 127, 127, 255));
  assert.equal(job.result.simulated[7], 255);
  assert.deepEqual(simulateImage(image, 'deutan', 'black').original, pixels(0, 0, 0, 255, 128, 0, 0, 255));
  assert.deepEqual(data, pixels(12, 34, 56, 0, 255, 0, 0, 128));
});

test('处理尺寸上限，极端纵横比和非法尺寸', () => {
  assert.deepEqual(planDimensions(1, 1), { width: 1, height: 1 });
  assert.deepEqual(planDimensions(4096, 1024), { width: 2048, height: 512 });
  assert.deepEqual(planDimensions(4000, 4000), { width: 1414, height: 1414 });
  assert.deepEqual(planDimensions(1, 8192), { width: 1, height: 2048 });
  for (const size of [[0, 15], [8193, 1], [4000, 4001], [1, 2.5]]) assert.equal(planDimensions(...size), null);
});

test('坐标从真实画布客户区映射并拒绝越界', () => {
  const rect = { left: 10, top: 20, width: 200, height: 100 };
  const size = { width: 4, height: 2 };
  for (const [x, y, px, py] of [[10, 20, 0, 0], [209, 20, 3, 0], [10, 119, 0, 1], [210, 120, 3, 1]]) {
    assert.deepEqual(clientPoint(x, y, rect, size), { x: px, y: py });
  }
  for (const [x, y] of [[9.99, 20], [10, 121], [NaN, 20], [10, Infinity]]) assert.equal(clientPoint(x, y, rect, size), null);
  assert.equal(parseCoordinate(' 003 ', 4), 3);
  for (const text of ['', '-1', '1.5', 'Infinity', '4', '0x1', '1e0', '9'.repeat(80)]) assert.equal(parseCoordinate(text, 4), null);
  const one = simulateImage({ width: 1, height: 1, data: pixels(255, 0, 0, 255) }, 'tritan', 'white');
  assert.deepEqual(samplePoint(one, { x: 0, y: 0 }), { original: [255, 0, 0], simulated: [255, 0, 15] });
  assert.equal(samplePoint(one, { x: 1, y: 0 }), null);
  assert.equal(samplePoint(one, { x: 0, y: 0.5 }), null);
});

test('对比范围和阈值精度', () => {
  assert.ok(Math.abs(luminanceRatio([0, 0, 0], [255, 255, 255]) - 21) < 1e-12);
  assert.equal(luminanceRatio(red, red), 1);
  assert.ok(Math.abs(luminanceRatio(red, green) - 2.91394) < 0.00001);
  assert.ok(Math.abs(luminanceRatio([163, 144, 0], [239, 214, 58]) - 2.19195) < 0.00001);
  for (const [value, text, band] of [
    [1, '1.00:1', 'contrastLow'], [2.999, '<3.00:1', 'contrastLow'],
    [3, '3.00:1', 'contrastMedium'], [4.499, '<4.50:1', 'contrastMedium'],
    [4.5, '4.50:1', 'contrastHigh'], [6.999, '7.00:1', 'contrastHigh'],
  ]) assert.deepEqual(describeRatio(value), { text, band });
});

test('两种 PNG 尺寸及手动双色卡分隔', () => {
  assert.deepEqual(exportDimensions({ width: 512, height: 256 }, 'simulation'), { width: 512, height: 256 });
  assert.deepEqual(exportDimensions({ width: 512, height: 256 }, 'comparison'), { width: 1032, height: 256 });
  assert.deepEqual(exportDimensions({ width: 256, height: 128 }, 'comparison'), { width: 520, height: 128 });
});
