import test from 'node:test';
import assert from 'node:assert/strict';
import {
  colorKey, EXAMPLE_BANDS, EXAMPLE_HEIGHT, extractPalette, paletteExport, sampleDimensions,
} from '../../src/lib/image-palette.ts';

const rgba = (...pixels) => Uint8ClampedArray.from(pixels.flat());
const gray = value => [value, value, value, 255];
const example = Uint8ClampedArray.from(Array.from({ length: EXAMPLE_HEIGHT }, () =>
  EXAMPLE_BANDS.flatMap(({ hex, width }) => {
    const key = colorKey(hex);
    return Array.from({ length: width }, () => [key >> 16, (key >> 8) & 255, key & 255, 255]).flat();
  })).flat());
const examplePalette = (limit = 6, locks, exclusions) =>
  extractPalette(example, 84, 24, limit, locks, exclusions);

test('sampling scales proportionally without enlarging and preserves a one-pixel side', () => {
  assert.deepEqual(sampleDimensions(8192, 1), { width: 256, height: 1 });
  assert.deepEqual(sampleDimensions(1024, 512), { width: 256, height: 128 });
  assert.deepEqual(sampleDimensions(127, 512), { width: 64, height: 256 });
  assert.deepEqual(sampleDimensions(84, 24), { width: 84, height: 24 });
});

test('invalid buffer sizes, dimensions and limits are rejected', () => {
  const pixel = rgba(gray(120));
  for (const [data, width, height, limit] of [
    [pixel, 2, 1, 6], [pixel, 0, 1, 6], [new Uint8ClampedArray(257 * 4), 257, 1, 6],
    [pixel, 1, 1.5, 6], [pixel, 1, 1, 5.5], [pixel, 1, 1, 4], [pixel, 1, 1, 9],
  ]) {
    assert.deepEqual(extractPalette(data, width, height, limit), { status: 'invalid-input' });
  }
});

test('alpha 0 and 127 are skipped while alpha 128 and 255 preserve RGB', () => {
  const result = extractPalette(rgba([5, 6, 7, 0], [0, 0, 0, 127], [1, 2, 3, 128], [9, 10, 11, 255]), 4, 1, 5);
  assert.equal(result.visiblePixels, 2);
  assert.deepEqual(result.colors, [
    { hex: '#010203', rgb: 'rgb(1, 2, 3)', count: 1, share: 0.5, locked: false },
    { hex: '#090A0B', rgb: 'rgb(9, 10, 11)', count: 1, share: 0.5, locked: false },
  ]);
});

test('transparent image has no visible samples and a solid image gives exactly one color', () => {
  const transparent = extractPalette(rgba([7, 6, 5, 0]), 1, 1, 6);
  assert.equal(transparent.status, 'no-visible');
  assert.equal(transparent.eligiblePixels, 0);
  assert.equal(transparent.visiblePixels, 0);
  assert.deepEqual(transparent.colors, []);
  const solid = extractPalette(rgba([7, 6, 5, 255], [7, 6, 5, 255]), 2, 1, 8);
  assert.equal(solid.status, 'ready');
  assert.deepEqual(solid.colors, [{ hex: '#070605', rgb: 'rgb(7, 6, 5)', count: 2, share: 1, locked: false }]);
});

test('six-band fixture has exact counts in descending order', () => {
  const { colors, visiblePixels, eligiblePixels } = examplePalette();
  assert.deepEqual(colors.map(color => color.hex), ['#C95D44', '#E5A947', '#234450', '#4A8F7A', '#F1E7D4', '#707070']);
  assert.deepEqual(colors.map(color => color.count), [576, 480, 384, 288, 192, 96]);
  assert.equal(visiblePixels, 2016);
  assert.equal(eligiblePixels, 2016);
});

test('median-cut and distance ties resolve deterministically for reversed input', () => {
  const levels = [0, 40, 80, 120, 160, 200].map(gray);
  for (const pixels of [levels, [...levels].reverse()]) {
    const { colors } = extractPalette(rgba(...pixels), 6, 1, 5);
    assert.deepEqual(colors.map(({ hex, count }) => [hex, count]), [
      ['#A0A0A0', 2], ['#000000', 1], ['#282828', 1], ['#505050', 1], ['#787878', 1],
    ]);
  }
  const locks = new Set([0, 40, 80, 120, 160].map(value => value * 0x010101));
  const { assignments } = extractPalette(rgba(...[0, 20, 40, 80, 120, 160].map(gray)), 6, 1, 5, locks);
  assert.deepEqual([...assignments.get(0)], [0, 0x141414]);
});

test('locked samples reserve places when lowering the limit and reject invalid combinations', () => {
  const locks = new Set([0x707070]);
  const result = examplePalette(5, locks);
  assert.equal(result.colors.length, 5);
  assert.equal(result.colors.find(color => color.hex === '#707070').locked, true);
  const sixLocks = new Set(EXAMPLE_BANDS.map(({ hex }) => colorKey(hex)));
  assert.deepEqual(examplePalette(5, sixLocks), { status: 'invalid-locks' });
  assert.deepEqual(examplePalette(5, locks, locks), { status: 'invalid-locks' });
});

test('exclusion removes entire assigned clusters and undo restores their denominator', () => {
  const pixels = rgba(...[0, 40, 80, 120, 160, 200].map(gray));
  const grouped = extractPalette(pixels, 6, 1, 5);
  const cluster = grouped.assignments.get(0xA0A0A0);
  assert.deepEqual([...cluster], [0xA0A0A0, 0xC8C8C8]);
  const reduced = extractPalette(pixels, 6, 1, 5, undefined, cluster);
  assert.equal(reduced.eligiblePixels, 4);
  assert.ok([...reduced.assignments.values()].every(keys => [...cluster].every(key => !keys.has(key))));
  assert.equal(reduced.colors.reduce((sum, color) => sum + color.count, 0), 4);

  const locks = new Set([0xC95D44]);
  const baseline = examplePalette(6, locks);
  const excluded = baseline.assignments.get(0x707070);
  assert.equal(examplePalette(6, locks, excluded).eligiblePixels, 1920);
  assert.equal(examplePalette(6, locks).eligiblePixels, 2016);
  const all = new Set([...baseline.assignments.values()].flatMap(keys => [...keys]));
  const empty = examplePalette(6, undefined, all);
  assert.equal(empty.status, 'all-excluded');
  assert.equal(empty.visiblePixels, 2016);
  assert.equal(empty.eligiblePixels, 0);
  assert.deepEqual(empty.colors, []);
});

test('export model keeps exact shares and only the agreed fields', () => {
  const result = examplePalette();
  const model = JSON.parse(JSON.stringify(paletteExport(result)));
  assert.deepEqual(Object.keys(model), ['version', 'sampleWidth', 'sampleHeight', 'visiblePixels', 'eligiblePixels', 'colors']);
  assert.deepEqual([model.version, model.sampleWidth, model.sampleHeight], [1, 84, 24]);
  assert.deepEqual(model.colors, result.colors);
  assert.deepEqual(Object.keys(model.colors[0]), ['hex', 'rgb', 'count', 'share', 'locked']);
  assert.equal(model.colors[0].share, 576 / 2016);
  assert.equal(model.colors.reduce((sum, color) => sum + color.count, 0), model.eligiblePixels);
});
