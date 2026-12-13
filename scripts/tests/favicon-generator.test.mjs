import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import {
  ICONS, LINK_MARKUP, DEFAULT_OPTIONS, inspectBitmap, validateOptions, composeIcon, validateIconPng,
} from '../../src/lib/favicon-generator.ts';

const names = [
  'favicon-16x16.png', 'favicon-32x32.png', 'favicon-48x48.png',
  'apple-touch-icon.png', 'icon-192x192.png', 'icon-512x512.png',
];
const sizes = [16, 32, 48, 180, 192, 512];
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function u32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}
function chunk(name, data = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
}
function png(width, height, ...extraChunks) {
  const header = Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]);
  const pixels = deflateSync(Buffer.alloc(height * (1 + width * 4)));
  return Buffer.concat([signature, chunk('IHDR', header), ...extraChunks, chunk('IDAT', pixels), chunk('IEND')]);
}

test('fixed favicon sizes and file names', () => {
  assert.deepEqual(ICONS.map(icon => icon.size), sizes);
  assert.deepEqual(ICONS.map(icon => icon.name), names);
});

test('recognizes static bitmap bytes and rejects masquerades, truncation and animation', () => {
  assert.deepEqual(inspectBitmap(png(64, 48)), {
    ok: true, value: { label: 'PNG', mime: 'image/png', width: 64, height: 48 },
  });
  assert.deepEqual(inspectBitmap(Buffer.from('not a PNG')), { ok: false, code: 'unsupported' });
  assert.deepEqual(inspectBitmap(png(1, 1).subarray(0, 24)), { ok: false, code: 'damaged' });
  assert.deepEqual(inspectBitmap(png(1, 1, chunk('acTL', Buffer.alloc(8)))), { ok: false, code: 'animated' });
  const webp = Buffer.from('524946461600000057454250565038580a00000002000000000000000000', 'hex');
  assert.deepEqual(inspectBitmap(webp), { ok: false, code: 'animated' });
});

test('enforces exact byte, edge and pixel limits', () => {
  const maxBytes = 16 * 1024 ** 2;
  const plain = png(8192, 1);
  const capped = png(8192, 1, chunk('tEXt', Buffer.alloc(maxBytes - plain.length - 12)));
  assert.equal(capped.length, maxBytes);
  assert.equal(inspectBitmap(capped).value.width, 8192);
  assert.deepEqual(inspectBitmap(Buffer.concat([capped, Buffer.from([0])])), { ok: false, code: 'inputLimit' });
  assert.deepEqual(inspectBitmap(Buffer.alloc(0)), { ok: false, code: 'empty' });
  assert.deepEqual(inspectBitmap(png(0, 1)), { ok: false, code: 'damaged' });
  assert.deepEqual(inspectBitmap(png(8193, 1)), { ok: false, code: 'headerLimit' });
  assert.equal(inspectBitmap(png(4000, 4000)).ok, true);
  assert.deepEqual(inspectBitmap(png(4000, 4001)), { ok: false, code: 'headerLimit' });
});

test('validates each settings field and normalizes solid colors', () => {
  const solid = { background: 'solid', color: ' #a1b2c3 ', radius: '50', padding: '25' };
  assert.deepEqual(validateOptions(solid), {
    ok: true, value: { background: 'solid', color: '#A1B2C3', radius: 50, padding: 25 },
  });
  for (const [field, inputs] of [
    ['padding', [26, '', ' ', '0.5', NaN]], ['radius', [51, -1, '5e1', Infinity]], ['color', ['#abc', 'a1b2c3']],
  ]) {
    for (const input of inputs) assert.deepEqual(validateOptions({ ...solid, [field]: input }), { ok: false, fields: [field] });
  }
  assert.deepEqual(validateOptions({ ...DEFAULT_OPTIONS, color: 'ignored' }), { ok: true, value: DEFAULT_OPTIONS });
});

test('preserves aspect ratio, centers pixels and bounds extreme aspect ratios', () => {
  const options = { ...DEFAULT_OPTIONS, radius: 50 };
  assert.deepEqual(composeIcon({ width: 120, height: 60 }, 32, options), {
    width: 24, height: 12, x: 4, y: 10, radius: 16, upscale: false,
  });
  assert.deepEqual(composeIcon({ width: 60, height: 120 }, 32, options), {
    width: 12, height: 24, x: 10, y: 4, radius: 16, upscale: false,
  });
  assert.equal(composeIcon({ width: 8192, height: 1 }, 16, DEFAULT_OPTIONS).height, 1);
  assert.equal(composeIcon({ width: 1, height: 8192 }, 16, DEFAULT_OPTIONS).width, 1);
});

test('reports upscaling for individual raster sizes only', () => {
  const source = { width: 64, height: 48 };
  assert.deepEqual(sizes.filter(size => composeIcon(source, size, DEFAULT_OPTIONS).upscale), [180, 192, 512]);
  assert.equal(composeIcon({ width: 24, height: 1 }, 32, DEFAULT_OPTIONS).upscale, false);
  assert.equal(sizes.some(size => composeIcon(source, size, DEFAULT_OPTIONS, true).upscale), false);
});

test('requires the full PNG container, MIME and exact target dimensions', () => {
  const bytes = png(16, 16);
  assert.deepEqual(validateIconPng('image/png', bytes, 16), {
    ok: true, value: { format: 'png', width: 16, height: 16 },
  });
  assert.deepEqual(validateIconPng('image/png', bytes, 32), { ok: false, code: 'outputDimensions' });
  assert.deepEqual(validateIconPng('image/jpeg', bytes, 16), { ok: false, code: 'outputFormat' });
  assert.deepEqual(validateIconPng('image/png', signature, 16), { ok: false, code: 'outputFormat' });
});

test('emits exactly six root-relative link elements separated by LF', () => {
  assert.equal(LINK_MARKUP, sizes.map((size, index) => size === 180
    ? '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">'
    : `<link rel="icon" type="image/png" sizes="${size}x${size}" href="/${names[index]}">`,
  ).join('\n'));
});
