import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARSETS, DEFAULT_OPTIONS, validateCharset, validateOptions, planAsciiDimensions, compositePixel,
  adjustLuminance, convertPixelsToAscii, serializePlain, serializeAnsi,
} from '../../src/lib/image-to-ascii.ts';

function fixture(columns, rows, pixelAt) {
  const width = columns * 2;
  const height = rows * 2;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixelAt(Math.floor(x / 2), Math.floor(y / 2)), (y * width + x) * 4);
  }
  return { width, height, data };
}
const gray = n => [n, n, n, 255];
const options = (customCharset = '@.', extra = {}) => ({ ...DEFAULT_OPTIONS, charset: 'custom', customCharset, ...extra });
const dims = (columns, rows) => ({ columns, rows, reduced: false });
const map = (pixels, opts = options()) => convertPixelsToAscii(pixels, dims(pixels.width / 2, pixels.height / 2), opts);

test('black, white, gray and inversion', () => {
  const pixels = fixture(2, 1, x => gray(x * 255));
  assert.equal(serializePlain(map(pixels).characters), '@.');
  assert.equal(serializePlain(map(pixels, options('@.', { invert: true })).characters), '.@');
  assert.equal(serializePlain(map(fixture(1, 1, () => gray(128)), options('@+.')).characters), '+');
});

test('brightness and contrast limits', () => {
  assert.equal(adjustLuminance(0, 100, 100), 255);
  assert.equal(adjustLuminance(255, -100, 100), 0);
  assert.equal(adjustLuminance(0, 0, 0), 127.5);
  assert.equal(adjustLuminance(255, 0, 0), 127.5);
  assert.equal(adjustLuminance(255, 100, 200), 255);
});

test('dimension and extreme aspect planning', () => {
  assert.deepEqual(planAsciiDimensions(100, 100, 80, 0.5), dims(80, 40));
  assert.deepEqual(planAsciiDimensions(400, 200, 80, 0.5), dims(80, 20));
  assert.deepEqual(planAsciiDimensions(1, 8192, 200, 0.5), { columns: 1, rows: 160, reduced: true });
  assert.deepEqual(planAsciiDimensions(8192, 1, 8, 0.3), dims(8, 1));
  assert.equal(planAsciiDimensions(0, 10, 80, 0.5), null);
  assert.equal(planAsciiDimensions(10, 10, 8.5, 0.5), null);
  assert.equal(planAsciiDimensions(10, 10, 80, Infinity), null);
  assert.deepEqual(planAsciiDimensions(100, 200, 200, 0.8), { columns: 100, rows: 160, reduced: true });
});

test('alpha composition and four-pixel average', () => {
  assert.deepEqual(compositePixel(255, 0, 0, 128, 'white'), [255, 127, 127]);
  assert.deepEqual(compositePixel(255, 0, 0, 128, 'black'), [128, 0, 0]);
  const pixels = { width: 2, height: 2, data: Uint8ClampedArray.from([...gray(0), ...gray(255), ...gray(0), ...gray(255)]) };
  assert.deepEqual(map(pixels, options('@+.')).colors, [[[128, 128, 128]]]);
  assert.equal(serializePlain(map(pixels, options('@+.')).characters), '+');
  const transparent = fixture(1, 1, () => [255, 0, 0, 0]);
  assert.equal(serializePlain(map(transparent).characters), '.');
  assert.equal(serializePlain(map(transparent, options('@.', { background: 'black' })).characters), '@');
});

test('character set validation preserves literal printable ASCII', () => {
  assert.equal(CHARSETS.classic.length, 10);
  assert.equal(CHARSETS.dense.length, 41);
  assert.equal(validateCharset(' <>&'), ' <>&');
  assert.equal(validateCharset('@. '), '@. ');
  const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  assert.equal(validateCharset(all), all);
  for (const input of ['@', '@@', '@.\n', '@\t', '@\x1b', '@中', '@Ａ', '']) assert.equal(validateCharset(input), null);
});

test('Bayer dithering uses deterministic row and column thresholds', () => {
  const pixels = fixture(4, 4, () => gray(128));
  const opts = options('@.', { dither: true });
  const expected = '@.@.\n.@.@\n@.@.\n.@.@';
  assert.equal(serializePlain(map(pixels, opts).characters), expected);
  assert.deepEqual(map(pixels, opts), map(pixels, opts));
});

test('bad dimensions or RGBA lengths are rejected', () => {
  const pixels = fixture(1, 1, () => gray(0));
  assert.equal(convertPixelsToAscii({ width: 0, height: 0, data: new Uint8ClampedArray() }, dims(0, 0), options()), null);
  assert.equal(convertPixelsToAscii({ ...pixels, data: new Uint8ClampedArray(1) }, dims(1, 1), options()), null);
  assert.equal(convertPixelsToAscii(pixels, dims(2, 1), options()), null);
  assert.equal(convertPixelsToAscii(pixels, dims(201, 161), options()), null);
});

test('invalid parameters do not enter conversion', () => {
  for (const extra of [{ width: NaN }, { width: Infinity }, { width: 8.5 }, { width: 201 },
    { cellAspect: 0.25 }, { cellAspect: 0.33 }, { contrast: 205 }, { brightness: -105 }, { background: 'blue' }]) {
    assert.equal(validateOptions(options('@.', extra)).ok, false);
    assert.equal(map(fixture(1, 1, () => gray(0)), options('@.', extra)), null);
  }
  assert.equal(validateOptions(options('@@')).ok, false);
  assert.equal(validateOptions(DEFAULT_OPTIONS).ok, true);
});

test('plain serialization retains all spaces and accepts all-space output', () => {
  assert.equal(serializePlain([['@', ' ', ' '], [' ', '@', ' ']]), '@  \n @ ');
  const result = map(fixture(3, 2, () => gray(255)), DEFAULT_OPTIONS);
  assert.equal(serializePlain(result.characters), '   \n   ');
  assert.equal(result.columns, 3);
  assert.equal(result.rows, 2);
});

test('ANSI merges matching colors, resets each row and preserves exact plain text', () => {
  const pixels = fixture(3, 2, x => x < 2 ? [255, 0, 0, 128] : gray(255));
  const result = map(pixels, options('@ '));
  const ansi = serializeAnsi(result.characters, result.colors);
  const line = '\x1b[38;2;255;127;127m' + result.characters[0].slice(0, 2).join('') + '\x1b[38;2;255;255;255m \x1b[0m';
  assert.equal(ansi, line + '\n' + line);
  assert.equal(ansi.replace(/\x1b\[[0-9;]*m/g, ''), serializePlain(result.characters));
  assert.deepEqual(map(pixels, options('@ ', { invert: true, contrast: 0, dither: true })).colors, result.colors);
});

test('conversion leaves source RGBA intact', () => {
  const pixels = fixture(4, 4, (x, y) => [x * 60, y * 60, 123, 128]);
  const before = pixels.data.slice();
  map(pixels, options('@.', { invert: true, dither: true }));
  assert.deepEqual(pixels.data, before);
});
