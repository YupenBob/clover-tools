import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { localizedPath } from '../../../config/routes.mjs';
import { snapshotInPage } from '../presentation-check.mjs';

const slug = 'image-palette';
const labels = {
  zh: ['zh-CN', '图片取色板', '原图 · 未选择', '色板 · 未提取', '截图提取颜色'],
  tw: ['zh-Hant', '圖片取色板', '原圖 · 未選擇', '色板 · 未提取', '截圖提取顏色'],
  en: ['en', 'Image Palette Extractor', 'Original · No image selected', 'Palette · No colors extracted', 'extract colors from image'],
  ja: ['ja', '画像カラーパレット抽出', '元画像 · 画像未選択', 'パレット · 未抽出', '画像から色を抽出'],
  ko: ['ko', '이미지 팔레트 추출기', '원본 · 선택한 이미지 없음', '팔레트 · 추출된 색상 없음', '이미지 색상 추출'],
};
const path = lang => localizedPath('/tools/fun/image-palette/', lang);
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const el = (page, id) => page.locator('#ip' + id);
const root = page => page.locator('#imagePalette');
const rows = page => el(page, 'Colors').locator('[data-hex]');
const item = (page, hex, action) => rows(page).filter({ has: page.locator(`[data-action="hex"][aria-label$="${hex}"]`) })
  .locator(`[data-action="${action}"]`);
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, `${slug}-${name}.png`) });
const bands = [
  ['#C95D44', 24], ['#E5A947', 20], ['#234450', 16], ['#4A8F7A', 12], ['#F1E7D4', 8], ['#707070', 4],
];
const hexes = bands.map(([hex]) => hex);
const desktop = { viewport: { width: 1280, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'] };
const mobile = { viewport: { width: 360, height: 800 }, colorScheme: 'dark', isMobile: true, hasTouch: true,
  deviceScaleFactor: 1, permissions: desktop.permissions };

function chunk(name, data) {
  const bytes = Buffer.concat([Buffer.from(name), data]);
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const header = Buffer.alloc(4);
  const footer = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  footer.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([header, bytes, footer]);
}

function makePng(width, height, scanlines, extra = []) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), ...extra,
    chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function stripes(stripes, height) {
  const width = stripes.reduce((sum, [, width]) => sum + width, 0);
  const scanline = Buffer.alloc(width * 4 + 1);
  let offset = 1;
  for (const [hex, width] of stripes) {
    const pixel = Buffer.from(hex.slice(1) + 'FF', 'hex');
    for (let i = 0; i < width; i++, offset += 4) pixel.copy(scanline, offset);
  }
  return makePng(width, height, Buffer.concat(Array(height).fill(scanline)));
}

const sixColors = stripes(bands, 24);
const oneColor = stripes([['#234450', 3]], 4);
const eightColors = stripes([...bands, ['#FFEEDD', 3], ['#003322', 2]], 24);
const fixture = (buffer = sixColors, name = 'bands.png', mimeType = 'image/png') => ({ buffer, name, mimeType });

async function monitor(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => {
    errors.push(dialog.type());
    await dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.paletteUnexpected = [];
    document.addEventListener('securitypolicyviolation', event => window.paletteUnexpected.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', event => window.paletteUnexpected.push(String(event.reason)));
  });
  return async () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.paletteUnexpected), []);
  };
}

async function open(page, base, lang, expected = 'primary') {
  const url = base + path(lang);
  await page.route(url, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  const response = await page.goto(url, { waitUntil: 'load' });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['content-security-policy'], csp);
  await waitView(page, expected);
}

const waitAttribute = (page, attribute, value) => page.waitForFunction(
  ([attribute, value]) => document.getElementById('imagePalette')?.getAttribute(attribute) === value,
  [attribute, value],
);
const waitView = (page, value) => waitAttribute(page, 'data-presentation-state', value);
const waitProcess = (page, value) => waitAttribute(page, 'data-process', value);
const focusId = page => page.evaluate(() => document.activeElement.id);

async function assertClipboard(page, value) {
  await page.waitForFunction(value => document.querySelector('#ipLive').textContent.endsWith(' ' + value), value);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), value);
}

async function reveal(page) {
  await el(page, 'Exit').click();
  await waitView(page, 'reveal');
}

async function sample(page) {
  await el(page, 'Sample').click();
  await waitProcess(page, 'ready');
}

async function choose(page, file = fixture(), state = 'ready') {
  await el(page, 'File').setInputFiles(file);
  await waitProcess(page, state);
}

async function shownColors(page) {
  return rows(page).evaluateAll(items => items.map(row => row.dataset.hex));
}

/** 锁定状态由异步重渲染落盘，直接断言会竞态；先轮询到目标数量再断言。 */
async function waitLocked(page, count) {
  await page.waitForFunction(expected => document.querySelectorAll('#ipColors [data-hex] [data-action="lock"][aria-pressed="true"]').length === expected, count);
}

async function setLimit(page, value) {
  await el(page, 'SettingsToggle').click();
  await waitView(page, 'settingsOpen');
  assert.equal(await focusId(page), 'ipColorLimit');
  assert.equal(await el(page, 'Preview').isVisible(), false);
  await el(page, 'ColorLimit').selectOption(String(value));
  await waitProcess(page, 'ready');
  await el(page, 'SettingsClose').click();
  await waitView(page, 'reveal');
  assert.equal(await focusId(page), 'ipSettingsToggle');
}

async function download(page, extension) {
  await el(page, 'Format').selectOption(extension);
  await page.locator('#ipDownload[href^="blob:"][aria-disabled="false"]').waitFor();
  const [file] = await Promise.all([page.waitForEvent('download'), el(page, 'Download').click()]);
  assert.equal(await file.failure(), null);
  assert.equal(file.suggestedFilename(), `image-palette.${extension}`);
  return readFile(await file.path());
}

async function layout(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  for (const id of ['Exit', 'Pick', 'Extract', 'SettingsToggle', 'Fullscreen']) {
    if (!await el(page, id).isVisible()) continue;
    const bounds = await el(page, id).boundingBox();
    assert.ok(bounds.width >= 44 && bounds.height >= 44, id + ' hit area');
  }
}

async function quiet(page, expected) {
  const snapshot = await page.evaluate(snapshotInPage);
  assert.deepEqual(snapshot.texts.map(item => item.text), expected);
  assert.deepEqual(snapshot.interactives.map(item => item.selector), ['a#ipExit']);
  assert.deepEqual(snapshot.surfaces, []);
}

async function metadata(page, lang) {
  const [locale, name, source, result] = labels[lang];
  assert.equal(await page.locator('html').getAttribute('lang'), locale);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('h1').textContent(), name);
  assert.equal(await page.locator('h1').isHidden(), true);
  assert.ok((await page.title()).endsWith(' - CloverTools'));
  assert.equal(new URL(await page.locator('link[rel="canonical"]').getAttribute('href')).pathname, path(lang));
  for (const [key, [htmlLang]] of Object.entries(labels)) {
    const alternates = page.locator(`link[rel="alternate"][hreflang="${htmlLang}"]`);
    assert.equal(new URL(await alternates.getAttribute('href')).pathname, path(key));
  }
  await quiet(page, [source, result]);
}

async function drop(page, kind) {
  assert.equal(await page.evaluate(kind => {
    const transfer = new DataTransfer();
    if (kind === 'files') {
      for (let i = 0; i < 2; i++) transfer.items.add(new File(['text'], i + '.png'));
    } else {
      transfer.setData(kind, kind === 'text/html' ? '<img src="https://example.invalid/p.png">' : 'https://example.invalid/p.png');
    }
    const dispatch = type => document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
    return !dispatch('dragover') && !dispatch('drop');
  }, kind), true);
  await waitProcess(page, 'error');
}

async function browserFixture(page, mime, oriented = false) {
  const data = await page.evaluate(mime => {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 8;
    const context = canvas.getContext('2d');
    context.fillStyle = '#F20000';
    context.fillRect(0, 0, 8, 8);
    context.fillStyle = '#003DEE';
    context.fillRect(8, 0, 8, 8);
    return canvas.toDataURL(mime, 1);
  }, mime);
  assert.ok(data.startsWith(`data:${mime};`));
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  if (!oriented) return bytes;
  // APP1, TIFF little-endian, one IFD entry for orientation 6 (rotate 90° clockwise).
  const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
  return Buffer.concat([bytes.subarray(0, 2), exif, bytes.subarray(2)]);
}

export async function run({ run, remember, base, artifacts }) {
  for (const [lang, [locale]] of Object.entries(labels)) {
    await run(`image palette: ${lang} desktop editing, clipboard and JSON`, { ...desktop, locale }, async (page, context) => {
      await remember(context, lang);
      const check = await monitor(page);
      await open(page, base, lang);
      await metadata(page, lang);
      await reveal(page);
      await layout(page);
      await sample(page);
      assert.deepEqual(await shownColors(page), hexes);
      await page.waitForFunction(() => document.querySelector('#ipPreview').naturalWidth === 84);
      assert.ok((await el(page, 'Source').textContent()).endsWith('PNG · 84 × 24 px'));

      await choose(page);
      const first = hexes[0];
      const hex = item(page, first, 'hex');
      await hex.focus();
      await page.keyboard.press('Enter');
      await assertClipboard(page, first);
      await item(page, first, 'rgb').focus();
      await page.keyboard.press('Space');
      await assertClipboard(page, 'rgb(201, 93, 68)');

      await item(page, first, 'lock').click();
      await waitProcess(page, 'ready');
      assert.equal(await item(page, first, 'lock').getAttribute('aria-pressed'), 'true');
      assert.equal(await item(page, first, 'exclude').isDisabled(), true);
      await item(page, '#707070', 'exclude').click();
      await waitProcess(page, 'ready');
      assert.deepEqual(await shownColors(page), hexes.slice(0, 5));
      const expectedPercent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(576 / 1920);
      assert.ok((await rows(page).first().locator('.ip-meta').textContent()).includes(expectedPercent));
      const excluded = JSON.parse(await download(page, 'json'));
      assert.deepEqual([excluded.version, excluded.sampleWidth, excluded.sampleHeight], [1, 84, 24]);
      assert.equal(excluded.visiblePixels, 2016);
      assert.equal(excluded.eligiblePixels, 1920);
      assert.deepEqual(excluded.colors[0], { hex: first, rgb: 'rgb(201, 93, 68)', count: 576, locked: true, share: 0.3 });
      assert.deepEqual(excluded.colors.map(({ hex }) => hex), hexes.slice(0, 5));

      await el(page, 'Undo').click();
      await waitProcess(page, 'ready');
      assert.equal(JSON.parse(await download(page, 'json')).eligiblePixels, 2016);
      await setLimit(page, 5);
      assert.equal(await rows(page).count(), 5);
      assert.equal(await item(page, first, 'lock').getAttribute('aria-pressed'), 'true');
      const reduced = JSON.parse(await download(page, 'json'));
      assert.equal(reduced.colors.length, 5);
      assert.equal(reduced.eligiblePixels, 2016);
      assert.equal(reduced.colors.reduce((sum, color) => sum + color.count, 0), 2016);
      await page.keyboard.press('Control+Enter');
      await waitProcess(page, 'ready');
      await shot(page, artifacts, lang);
      const slots = await Promise.all(['Source', 'Result'].map(id => el(page, id).textContent()));
      await page.keyboard.press('Escape');
      await waitView(page, 'primary');
      assert.equal(await focusId(page), 'ipExit');
      assert.match(slots[1], / · #[0-9A-F]{6}(?: #[0-9A-F]{6}){4}$/);
      await quiet(page, slots);
      await check();
    });
  }

  await run('image palette: real JPEG, WebP, oriented preview and PNG/SVG exports', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await open(page, base, 'en');
    await reveal(page);
    await choose(page, fixture(await browserFixture(page, 'image/jpeg'), 'photo.jpg', 'image/jpeg'));
    assert.equal(await el(page, 'Source').textContent(), 'Original · JPG · 16 × 8 px');
    await choose(page, fixture(await browserFixture(page, 'image/jpeg', true), 'rotated.jpg', 'image/jpeg'));
    assert.equal(await el(page, 'Source').textContent(), 'Original · JPG · 8 × 16 px');
    await page.waitForFunction(() => document.querySelector('#ipPreview').naturalHeight === 16);
    const rotated = await el(page, 'Preview').evaluate(image => {
      const canvas = document.createElement('canvas');
      canvas.width = 8;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [4, 12].map(y => Array.from(ctx.getImageData(4, y, 1, 1).data));
    });
    assert.ok(rotated[0][0] > 220 && rotated[0][2] < 50, JSON.stringify(rotated));
    assert.ok(rotated[1][0] < 50 && rotated[1][2] > 220, JSON.stringify(rotated));
    await choose(page, fixture(await browserFixture(page, 'image/webp'), 'photo.webp', 'image/webp'));
    assert.equal(await el(page, 'Source').textContent(), 'Original · WebP · 16 × 8 px');
    await choose(page, fixture(sixColors, 'payload.jpg', 'image/jpeg'));
    assert.equal(await el(page, 'Source').textContent(), 'Original · PNG · 84 × 24 px');
    await item(page, '#707070', 'exclude').click();
    await waitProcess(page, 'ready');

    const png = await download(page, 'png');
    const actual = await page.evaluate(async bytes => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return {
        size: [canvas.width, canvas.height],
        centers: [64, 192, 320, 448, 576].map(x => Array.from(ctx.getImageData(x, 48, 1, 1).data)),
        label: Array.from(ctx.getImageData(1, 110, 1, 1).data),
      };
    }, [...png]);
    assert.deepEqual(actual.size, [640, 128]);
    assert.deepEqual(actual.centers, hexes.slice(0, 5).map(hex => [...Buffer.from(hex.slice(1) + 'FF', 'hex')]));
    assert.deepEqual(actual.label, [255, 255, 255, 255]);

    const svg = await download(page, 'svg');
    const parsed = await page.evaluate(xml => {
      const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
      return {
        box: doc.documentElement.getAttribute('viewBox'),
        labels: [...doc.querySelectorAll('text')].map(node => node.textContent),
        fills: [...doc.querySelectorAll('rect')].map(node => node.getAttribute('fill')),
      };
    }, svg.toString());
    assert.deepEqual(parsed, { box: '0 0 640 128', labels: hexes.slice(0, 5), fills: ['#FFFFFF', ...hexes.slice(0, 5)] });
    await check();
  });

  await run('image palette: rejected inputs, transparency, cancellation and recovery', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await open(page, base, 'en');
    await reveal(page);
    const dir = await mkdtemp(join(tmpdir(), 'image-palette-case-'));
    try {
      const oversized = join(dir, 'large.png');
      await writeFile(oversized, Buffer.alloc(16 * 1024 ** 2 + 1));
      const cases = [
        ['Unsupported format', () => choose(page, fixture(Buffer.from('not an image')), 'error')],
        ['could not be read', () => choose(page, fixture(sixColors.subarray(0, 41)), 'error')],
        ['Animated images', () => choose(page, fixture(makePng(2, 1, Buffer.alloc(9), [
          chunk('acTL', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0])),
        ])), 'error')],
        ['file is empty', () => choose(page, fixture(Buffer.alloc(0)), 'error')],
        ['one image at a time', () => drop(page, 'files')],
        ['Web addresses', () => drop(page, 'text/uri-list')],
        ['HTML', () => drop(page, 'text/html')],
        ['16 MiB', () => choose(page, oversized, 'error')],
        ['8192 px', () => choose(page, fixture(makePng(8193, 1, Buffer.alloc(0))), 'error')],
        ['16,000,000 pixels', () => choose(page, fixture(makePng(8192, 2000, Buffer.alloc(0))), 'error')],
        ['No pixels', () => choose(page, fixture(makePng(1, 1, Buffer.alloc(5))), 'no-visible')],
      ];
      for (const [reason, reject] of cases) {
        await choose(page);
        await reject();
        assert.ok((await el(page, 'Status').textContent()).includes(reason), reason);
        assert.equal(await el(page, 'Status').isVisible(), true);
        assert.equal(await rows(page).count(), 0);
        assert.equal(await el(page, 'Download').getAttribute('href'), null);
        assert.equal(await el(page, 'Pick').isEnabled(), true);
      }
      await choose(page, fixture(oneColor));
      assert.deepEqual(await shownColors(page), ['#234450']);
      await el(page, 'File').dispatchEvent('cancel');
      assert.deepEqual(await shownColors(page), ['#234450']);
      await choose(page, fixture(oneColor));
      assert.deepEqual(await shownColors(page), ['#234450']);
      await item(page, '#234450', 'exclude').click();
      await waitProcess(page, 'all-excluded');
      assert.equal(await el(page, 'Preview').isVisible(), true);
      assert.equal(await el(page, 'Restore').isVisible(), true);
      assert.equal(await el(page, 'Download').getAttribute('href'), null);
      await el(page, 'Restore').click();
      await waitProcess(page, 'ready');
      assert.equal(JSON.parse(await download(page, 'json')).eligiblePixels, 12);
      const dragged = await page.evaluateHandle(bytes => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([Uint8Array.from(bytes)], 'bands.png', { type: 'image/png' }));
        return transfer;
      }, [...sixColors]);
      await page.locator('#ipReveal').dispatchEvent('drop', { dataTransfer: dragged });
      await dragged.dispose();
      await waitProcess(page, 'ready');
      assert.deepEqual(await shownColors(page), hexes);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    await check();
  });

  await run('image palette: versioned decode, export and clipboard callbacks', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await page.addInitScript(() => {
      const decode = window.createImageBitmap.bind(window);
      const encode = HTMLCanvasElement.prototype.toBlob;
      window.paletteDecodeCount = 0;
      window.createImageBitmap = async (...args) => {
        window.paletteDecodeCount++;
        if (window.paletteDecodeCount === 1) await new Promise(resolve => { window.paletteResumeDecode = resolve; });
        return decode(...args);
      };
      HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
        encode.call(this, blob => {
          if (this.width === 768) window.paletteFinishPNG = () => callback(blob);
          else callback(blob);
        }, ...args);
      };
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => new Promise((_, reject) => { window.paletteRejectCopy = reject; }) },
      });
    });
    await open(page, base, 'en');
    await reveal(page);
    await el(page, 'File').setInputFiles(fixture());
    await page.waitForFunction(() => window.paletteResumeDecode);
    await el(page, 'File').setInputFiles(fixture());
    await el(page, 'File').setInputFiles(fixture(oneColor));
    assert.equal(await page.evaluate(() => window.paletteDecodeCount), 1);
    await page.evaluate(() => { window.paletteResumeDecode(); });
    await waitProcess(page, 'ready');
    assert.equal(await page.evaluate(() => window.paletteDecodeCount), 2);
    assert.deepEqual(await shownColors(page), ['#234450']);
    await item(page, '#234450', 'rgb').click();
    await page.waitForFunction(() => window.paletteRejectCopy);
    await choose(page);
    await page.waitForFunction(() => window.paletteFinishPNG);
    await page.evaluate(() => { window.paletteRejectCopy(new Error('denied')); });
    assert.equal(await el(page, 'ManualField').isVisible(), false);
    assert.equal(await el(page, 'Download').getAttribute('href'), null);
    assert.equal(JSON.parse(await download(page, 'json')).eligiblePixels, 2016);
    await el(page, 'Clear').click();
    await page.evaluate(() => { window.paletteFinishPNG(); });
    await waitProcess(page, 'empty');
    assert.equal(await el(page, 'Download').getAttribute('href'), null);
    assert.equal(await el(page, 'Preview').getAttribute('src'), null);
    assert.deepEqual(await shownColors(page), []);
    await check();
  });

  await run('image palette: failed PNG export preserves colors and other formats', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await page.addInitScript(() => {
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
        if (this.width === 768 && !window.paletteAllowPNG) callback(null);
        else encode.call(this, callback, ...args);
      };
    });
    await open(page, base, 'en');
    await reveal(page);
    await choose(page);
    await el(page, 'RetryExport').waitFor();
    assert.match(await el(page, 'ExportStatus').textContent(), /format could not be generated/);
    assert.deepEqual(await shownColors(page), hexes);
    assert.match((await download(page, 'svg')).toString(), /viewBox="0 0 768 128"/);
    await el(page, 'Format').selectOption('png');
    await el(page, 'RetryExport').waitFor();
    await page.evaluate(() => { window.paletteAllowPNG = true; });
    await el(page, 'RetryExport').click();
    assert.equal((await download(page, 'png')).subarray(1, 4).toString(), 'PNG');
    await check();
  });

  await run('image palette: blocked scripts and static help', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await page.route('**/*', route => route.request().resourceType() === 'script' ? route.abort() : route.fallback());
    await open(page, base, 'en', 'firstLoad');
    await quiet(page, labels.en.slice(2, 4));
    await page.keyboard.press('Tab');
    assert.equal(await focusId(page), 'ipExit');
    assert.equal(await page.locator('body > header, body > footer').evaluateAll(nodes =>
      nodes.every(node => getComputedStyle(node).display === 'none')), true);
    await el(page, 'Exit').click();
    await el(page, 'StaticHelp').waitFor();
    assert.match(await el(page, 'StaticHelp').textContent(), /Enable JavaScript/);
    await check();
  });

  await run('image palette: reveal, keyboard focus, settings and fullscreen fallback', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await page.addInitScript(() => {
      HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error('denied'));
    });
    await open(page, base, 'en');
    await page.mouse.move(20, 20);
    await waitView(page, 'reveal');
    await page.keyboard.press('Escape');
    await waitView(page, 'primary');
    assert.equal(await focusId(page), 'ipExit');
    await check();
    await page.reload({ waitUntil: 'load' });
    await waitView(page, 'primary');
    await page.keyboard.press('Tab');
    await waitView(page, 'reveal');
    assert.equal(await focusId(page), 'ipExit');
    assert.ok(await el(page, 'Exit').evaluate(node => node.matches(':focus-visible')));
    await page.keyboard.press('Tab');
    assert.equal(await focusId(page), 'ipPick');
    await page.keyboard.press('F2');
    await waitView(page, 'settingsOpen');
    assert.equal(await focusId(page), 'ipColorLimit');
    await page.keyboard.press('Escape');
    await waitView(page, 'reveal');
    assert.equal(await focusId(page), 'ipPick');
    await sample(page);
    await page.keyboard.press('F10');
    await waitView(page, 'fullscreen');
    assert.equal(await root(page).getAttribute('data-presentation-mode'), 'fallback');
    await quiet(page, ['Original · PNG · 84 × 24 px', 'Palette · ' + hexes.join(' ')]);
    assert.equal(await el(page, 'FullscreenNotice').isVisible(), false);
    await page.keyboard.press('Escape');
    await waitView(page, 'primary');
    assert.equal(await focusId(page), 'ipExit');
    await reveal(page);
    assert.equal(await el(page, 'FullscreenNotice').isVisible(), true);
    await check();
  });

  await run('image palette: Canvas unavailable, then recovered and clipboard denied', {}, async (page, context) => {
    await remember(context, 'en');
    const check = await monitor(page);
    await page.addInitScript(() => {
      const context2d = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        return window.paletteAllowCanvas ? context2d.apply(this, args) : null;
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
      });
    });
    await open(page, base, 'en', 'degraded');
    await quiet(page, labels.en.slice(2, 4));
    await reveal(page);
    assert.match(await el(page, 'Status').textContent(), /Canvas/);
    await choose(page, fixture(), 'error');
    assert.equal(await el(page, 'Preview').getAttribute('src'), null);
    await page.evaluate(() => { window.paletteAllowCanvas = true; });
    await choose(page);
    await item(page, '#C95D44', 'rgb').focus();
    await page.keyboard.press('Space');
    await el(page, 'Manual').waitFor();
    assert.equal(await focusId(page), 'ipManual');
    assert.deepEqual(await el(page, 'Manual').evaluate(field =>
      [field.readOnly, field.value.slice(field.selectionStart, field.selectionEnd)]), [true, 'rgb(201, 93, 68)']);
    assert.equal(await root(page).getAttribute('data-presentation-degraded'), '');
    await el(page, 'Extract').click();
    await waitProcess(page, 'ready');
    assert.equal(await root(page).getAttribute('data-presentation-degraded'), null);
    await check();
  });

  for (const [lang, [locale]] of Object.entries(labels)) {
    await run(`image palette: ${lang} 360px dark touch layout`, { ...mobile, locale }, async (page, context) => {
      await remember(context, lang);
      const check = await monitor(page);
      await open(page, base, lang);
      await layout(page);
      await el(page, 'Exit').tap();
      await waitView(page, 'reveal');
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await choose(page, fixture(eightColors));
      if (lang === 'en' || lang === 'ja') {
        await setLimit(page, 8);
        assert.equal(await rows(page).count(), 8);
        for (const hex of await shownColors(page)) {
          await item(page, hex, 'lock').click();
          await waitProcess(page, 'ready');
        }
        await waitLocked(page, 8);
        await el(page, 'SettingsToggle').click();
        await waitView(page, 'settingsOpen');
        // isDisabled() 只认 button/input/select/textarea，对 <option> 恒为 false；必须读 DOM 状态。
        const blockedLimits = await el(page, 'ColorLimit').locator('option').evaluateAll(options =>
          options.filter(option => option.matches(':disabled')).map(option => Number(option.value)));
        assert.deepEqual(blockedLimits, [5, 6, 7]);
        assert.equal(await el(page, 'ColorLimit').locator('option[value="8"]').evaluate(option => option.matches(':disabled')), false);
        await el(page, 'SettingsClose').click();
        const first = (await shownColors(page))[0];
        await item(page, first, 'hex').tap();
        await assertClipboard(page, first);
        assert.equal(JSON.parse(await download(page, 'json')).colors.length, 8);
        const png = await download(page, 'png');
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 128]);
      }
      await layout(page);
      assert.ok((await el(page, 'Preview').boundingBox()).y < (await rows(page).first().boundingBox()).y);
      await el(page, 'Exit').scrollIntoViewIfNeeded();
      await shot(page, artifacts, `${lang}-360-dark`);
      await check();
    });
  }

  const timeOutputs = [];
  for (const [timezoneId, date] of [['Pacific/Honolulu', '2026-11-30T23:59:59-10:00'], ['Asia/Tokyo', '2026-12-01T00:00:01+09:00']]) {
    await run(`image palette: offline determinism in ${timezoneId}`, { timezoneId }, async (page, context) => {
      await remember(context, 'en');
      const check = await monitor(page);
      await page.clock.setFixedTime(new Date(date));
      await open(page, base, 'en');
      await context.setOffline(true);
      const requests = [];
      page.on('request', request => {
        if (/^https?:/.test(request.url())) requests.push(request.url());
      });
      await reveal(page);
      await sample(page);
      await item(page, '#707070', 'exclude').click();
      await waitProcess(page, 'ready');
      await setLimit(page, 5);
      const output = [
        await el(page, 'Source').textContent(), await el(page, 'Result').textContent(),
        (await download(page, 'json')).toString(),
      ];
      timeOutputs.push(output);
      assert.deepEqual(output, timeOutputs[0]);
      assert.deepEqual(requests, []);
      await check();
    });
  }

  await run('image palette: five-language category and search discovery', {}, async (page, context) => {
    const check = await monitor(page);
    for (const [lang, [, , , , term]] of Object.entries(labels)) {
      await remember(context, lang);
      const category = await page.goto(base + localizedPath('/tools/fun/', lang));
      assert.equal(category.status(), 200);
      await page.locator(`a.tool-card[href="${path(lang)}"]`).waitFor();
      const indexPath = localizedPath('/search-index.json', lang);
      const home = await page.goto(base + localizedPath('/', lang), { waitUntil: 'load' });
      assert.equal(home.status(), 200);
      const index = await page.request.get(base + indexPath);
      assert.equal(index.status(), 200);
      assert.equal((await index.json()).filter(entry => entry.slug === slug).length, 1);
      await page.locator('#toolSearch').fill(term);
      await page.waitForFunction(url => {
        const cards = [...document.querySelectorAll('.tool-card')].filter(card => card.getClientRects().length > 0);
        return cards.length > 0 && cards.length < 10 && cards.some(card => card.getAttribute('href') === url);
      }, path(lang));
      await check();
    }
  });
}
