import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { snapshotInPage } from '../presentation-check.mjs';

const slug = 'image-to-ascii';
const path = lang => localizedPath('/tools/fun/image-to-ascii/', lang);
const el = (page, id) => page.locator('#ia' + id);
const root = page => page.locator('#imageToAscii');
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, `${slug}-${name}.png`) });
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const desktop = { viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true };
const mobile = { viewport: { width: 360, height: 800 }, colorScheme: 'dark', isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const labels = {
  zh: ['原图 · 未选择', 'ASCII · 未生成', '选择图片'],
  tw: ['原圖 · 未選擇', 'ASCII · 未生成', '選擇圖片'],
  en: ['Source image · No image', 'ASCII · Not generated', 'Choose image'],
  ko: ['원본 · 선택한 이미지 없음', 'ASCII · 변환 전', '이미지 선택'],
  ja: ['元画像 · 画像未選択', 'ASCII · 未変換', '画像を選択'],
};

function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name), data]);
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, checksum]);
}
function png(width, height, colorAt, extra = []) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4 + 1;
  const row = Buffer.alloc(stride);
  for (let x = 0; x < width; x++) row.set(colorAt(x), 1 + x * 4);
  const scanlines = Buffer.alloc(stride * height);
  scanlines.fill(row);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...extra,
    chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const black = [0, 0, 0, 255];
const white = [255, 255, 255, 255];
const bands = png(8, 4, x => x < 4 ? black : white);
const whiteImage = png(8, 4, () => white);
const fixture = (buffer = bands, name = 'bands.png', mimeType = 'image/png') => ({ buffer, name, mimeType });
const plainExpected = '@@@@....\n@@@@....';
const invertedExpected = '....@@@@\n....@@@@';
const stripAnsi = text => text.replace(/\x1b\[[0-9;]*m/g, '');

function waitAttribute(page, attribute, expected) {
  return page.waitForFunction(([attribute, expected]) =>
    document.getElementById('imageToAscii').getAttribute(attribute) === expected, [attribute, expected]);
}
const view = (page, expected) => waitAttribute(page, 'data-presentation-state', expected);
const phase = (page, expected) => waitAttribute(page, 'data-process', expected);
const waitText = (page, id, expected) => page.waitForFunction(([id, value]) =>
  document.getElementById('ia' + id).textContent === value, [id, expected]);
const art = page => el(page, 'Art').textContent();

async function monitor(page) {
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.iaViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.iaViolations.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', event => window.iaViolations.push(String(event.reason)));
  });
  return {
    track: () => page.on('request', request => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    }),
    clean: async () => {
      assert.deepEqual(errors, [], 'page errors');
      assert.deepEqual(await page.evaluate(() => window.iaViolations), [], 'CSP or promise errors');
      assert.deepEqual(requests, [], 'tool made HTTP requests');
    },
  };
}

async function open(page, base, lang, state = 'primary') {
  const url = base + path(lang);
  await page.route(url, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  const response = await page.goto(url, { waitUntil: 'load' });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['content-security-policy'], csp);
  await view(page, state);
}

async function compact(page, lang, state = 'primary') {
  const snapshot = await page.evaluate(snapshotInPage);
  assert.equal(snapshot.state, state);
  assert.deepEqual(snapshot.texts.map(row => row.text), labels[lang].slice(0, 2));
  assert.deepEqual(snapshot.interactives.map(row => row.selector), ['a#iaExit']);
  assert.deepEqual(snapshot.surfaces, []);
}

async function upload(page, payload = fixture(), expected = 'ready') {
  await el(page, 'File').setInputFiles(payload);
  await phase(page, expected);
}

async function customSettings(page, charset = '@.') {
  await el(page, 'SettingsToggle').click();
  await view(page, 'settingsOpen');
  await el(page, '-width').fill('8');
  await el(page, '-cellAspect').fill('0.5');
  await el(page, 'Charset').selectOption('custom');
  await el(page, 'CustomCharset').fill(charset);
  await phase(page, 'ready');
}

async function download(page, id, expectedName, expected) {
  const promise = page.waitForEvent('download');
  await el(page, id).click();
  const file = await promise;
  assert.equal(file.suggestedFilename(), expectedName);
  assert.deepEqual(await readFile(await file.path()), Buffer.from(expected, 'utf8'));
}

async function clipboard(page, id, expected) {
  await el(page, id).click();
  await page.waitForFunction(async value => await navigator.clipboard.readText() === value, expected);
}

async function generatedImage(page, mime) {
  const base64 = await page.evaluate(mime => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 4, 4);
    ctx.fillStyle = '#fff';
    ctx.fillRect(4, 0, 4, 4);
    const value = canvas.toDataURL(mime);
    if (!value.startsWith('data:' + mime + ';')) throw new Error('Browser encoder unavailable: ' + mime);
    return value.split(',')[1];
  }, mime);
  return fixture(Buffer.from(base64, 'base64'), 'test.' + mime.split('/')[1], mime);
}

async function drop(page, files, url = '') {
  await el(page, 'Drop').evaluate((node, { files, url }) => {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(new File([Uint8Array.from(file.bytes)], file.name, { type: 'image/png' }));
    if (url) transfer.setData('text/uri-list', url);
    node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { files: files.map(file => ({ name: file.name, bytes: [...file.buffer] })), url });
}

export async function run({ run, remember, base, artifacts }) {
  for (const lang of Object.keys(labels)) {
    await run(`image to ASCII: ${lang} core, real clipboard and downloads`, { ...desktop, locale: LOCALES[lang].htmlLang }, async (page, context) => {
      await remember(context, lang);
      const checks = await monitor(page);
      await open(page, base, lang);
      await compact(page, lang);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'iaExit');
      await page.keyboard.press('Enter');
      await view(page, 'reveal');
      assert.equal((await el(page, 'Pick').textContent()).trim(), labels[lang][2]);
      checks.track();
      await upload(page);
      await customSettings(page);
      await waitText(page, 'Art', plainExpected);
      assert.equal(await el(page, 'Result').textContent(), 'ASCII · 8 × 2');
      await el(page, 'Invert').check();
      await waitText(page, 'Art', invertedExpected);
      await el(page, '-width').fill('16');
      await waitText(page, 'Result', 'ASCII · 16 × 4');
      await el(page, '-cellAspect').fill('0.75');
      await waitText(page, 'Result', 'ASCII · 16 × 6');
      await el(page, 'Invert').uncheck();
      await el(page, '-brightness').fill('100');
      await waitText(page, 'Art', Array(6).fill('.'.repeat(16)).join('\n'));
      await el(page, '-brightness').fill('0');
      await el(page, '-contrast').fill('0');
      await waitText(page, 'Art', Array(6).fill('.'.repeat(16)).join('\n'));
      await el(page, 'Dither').check();
      await page.waitForFunction(() => document.getElementById('iaArt').textContent.includes('@'));
      await el(page, 'Dither').uncheck();
      await el(page, '-contrast').fill('100');
      await el(page, '-width').fill('8');
      await el(page, '-cellAspect').fill('0.5');
      await waitText(page, 'Art', plainExpected);
      await clipboard(page, 'CopyPlain', plainExpected);
      await el(page, 'AnsiColor').check();
      await phase(page, 'ready');
      assert.ok(await el(page, 'Art').locator('span').count() > 0);
      // The 2× sampling canvas may interpolate the boundary pixels.
      const ansi = await el(page, 'Art').evaluate(node => {
        let text = '';
        for (const child of node.childNodes) {
          if (child.nodeType === Node.TEXT_NODE) text += '\x1b[0m\n';
          else {
            const color = child.style.color.match(/\d+/g).join(';');
            text += '\x1b[38;2;' + color + 'm' + child.textContent;
          }
        }
        return text + '\x1b[0m';
      });
      assert.match(ansi, /^\x1b\[38;2;0;0;0m@/);
      assert.match(ansi, /\x1b\[38;2;255;255;255m\.+\x1b\[0m$/);
      await clipboard(page, 'CopyAnsi', ansi);
      assert.equal(stripAnsi(ansi), plainExpected);
      await download(page, 'DownloadPlain', 'image-to-ascii.txt', plainExpected);
      await download(page, 'DownloadAnsi', 'image-to-ascii-ansi.txt', ansi);
      await shot(page, artifacts, lang + '-settings-ansi');
      await el(page, 'SettingsClose').click();
      await view(page, 'reveal');
      await el(page, 'Exit').click();
      await view(page, 'primary');
      await waitText(page, 'Result', 'ASCII · 8 × 2\n' + plainExpected);
      await el(page, 'Exit').click();
      await view(page, 'reveal');
      assert.equal(await art(page), plainExpected);
      await el(page, 'SettingsToggle').click();
      assert.equal(await el(page, 'CustomCharset').inputValue(), '@.');
      await el(page, 'SettingsClose').click();
      await el(page, 'Clear').click();
      await phase(page, 'empty');
      assert.ok(await el(page, 'CopyPlain').isDisabled());
      assert.ok(await el(page, 'DownloadPlain').isDisabled());
      await el(page, 'Sample').click();
      await phase(page, 'ready');
      assert.match(await el(page, 'Source').textContent(), /PNG · 128 × 64 px$/);
      await shot(page, artifacts, lang + '-sample');
      await checks.clean();
    });
  }

  await run('image to ASCII: file format, limits, drag/drop, transparency and safe custom characters', desktop, async (page, context) => {
    await remember(context, 'en');
    const checks = await monitor(page);
    await open(page, base, 'en');
    await el(page, 'Exit').click();
    for (const [mime, format] of [['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']]) {
      await upload(page, await generatedImage(page, mime));
      assert.equal(await el(page, 'Source').textContent(), `Source image · ${format} · 8 × 4 px`);
    }
    const oversizedHeader = Buffer.from(bands);
    oversizedHeader.writeUInt32BE(8193, 16);
    const invalid = [
      [fixture(Buffer.alloc(0)), /empty/i],
      [fixture(Buffer.from('not an image')), /static/i],
      [fixture(bands.subarray(0, 30)), /damaged/i],
      [fixture(png(8, 4, () => black, [chunk('acTL', Buffer.alloc(8))])), /animation/i],
      [fixture(Buffer.alloc(16 * 1024 ** 2 + 1)), /16 MiB/i],
      [fixture(oversizedHeader), /8192/i],
    ];
    for (const [payload, reason] of invalid) {
      await upload(page, payload, 'error');
      assert.match(await el(page, 'Status').textContent(), reason);
      assert.ok(await el(page, 'CopyPlain').isDisabled());
      assert.ok(await el(page, 'DownloadPlain').isDisabled());
      assert.ok((await el(page, 'Live').textContent()).length > 0);
    }
    await drop(page, [fixture(), fixture(whiteImage)]);
    await phase(page, 'error');
    assert.match(await el(page, 'Status').textContent(), /one image/i);
    await drop(page, [], 'https://example.invalid/image.png');
    await phase(page, 'error');
    assert.match(await el(page, 'Status').textContent(), /local image/i);
    await drop(page, [fixture(png(8, 4, () => [0, 0, 0, 0]))]);
    await phase(page, 'ready');
    const baseline = await art(page);
    await customSettings(page, '<>& ');
    await waitText(page, 'Art', '        \n        ');
    await el(page, 'Background').selectOption('black');
    await waitText(page, 'Art', '<<<<<<<<\n<<<<<<<<');
    assert.equal(await el(page, 'Art').locator('span, script, img').count(), 0);
    await el(page, 'CustomCharset').fill('@@');
    await phase(page, 'error');
    assert.ok(await el(page, 'CharsetError').isVisible());
    assert.ok(await el(page, 'CopyPlain').isDisabled());
    await el(page, 'CustomCharset').fill('@.');
    await phase(page, 'ready');
    await el(page, '-width').fill('');
    await phase(page, 'error');
    assert.equal(await el(page, '-width').getAttribute('aria-invalid'), 'true');
    await el(page, 'Restore').click();
    await waitText(page, 'Art', baseline);
    await phase(page, 'ready');
    await el(page, 'SettingsClose').click();
    await download(page, 'DownloadPlain', 'image-to-ascii.txt', baseline);
    await upload(page, fixture(png(3000, 1000, () => black), 'large.png'));
    const sampling = await el(page, 'Sampling').textContent();
    assert.match(sampling, /^2048 × 682 px$/);
    await upload(page, fixture(png(1, 8192, () => black), 'tall.png'));
    assert.equal(await el(page, 'Result').textContent(), 'ASCII · 1 × 160');
    assert.ok(await el(page, 'Reduced').isVisible());
    await checks.clean();
  });

  await run('image to ASCII: latest decode wins and clear invalidates a delayed image', desktop, async (page, context) => {
    await remember(context, 'en');
    await page.addInitScript(() => {
      const original = window.createImageBitmap.bind(window);
      window.iaDecodeStart = 0;
      window.iaDecodeClosed = 0;
      window.iaDecodeRelease = [];
      window.createImageBitmap = async (...args) => {
        const bitmap = await original(...args);
        const close = bitmap.close.bind(bitmap);
        bitmap.close = () => { close(); window.iaDecodeClosed++; };
        window.iaDecodeStart++;
        await new Promise(resolve => window.iaDecodeRelease.push(resolve));
        return bitmap;
      };
    });
    const checks = await monitor(page);
    await open(page, base, 'en');
    await el(page, 'Exit').click();
    await el(page, 'File').setInputFiles(fixture());
    await page.waitForFunction(() => window.iaDecodeStart === 1);
    await el(page, 'File').setInputFiles(fixture(whiteImage, 'white.png'));
    await page.evaluate(() => window.iaDecodeRelease.shift()());
    await page.waitForFunction(() => window.iaDecodeStart === 2);
    await page.evaluate(() => window.iaDecodeRelease.shift()());
    await phase(page, 'ready');
    assert.equal(await el(page, 'Filename').textContent(), 'white.png');
    assert.match(await art(page), /^[ \n]+$/);
    await el(page, 'File').setInputFiles(fixture());
    await page.waitForFunction(() => window.iaDecodeStart === 3);
    await el(page, 'Clear').click();
    await phase(page, 'empty');
    await page.evaluate(() => window.iaDecodeRelease.shift()());
    // The next sample can enter decoding only after the previous import releases its bitmap.
    await el(page, 'Sample').click();
    await page.waitForFunction(() => window.iaDecodeStart === 4);
    await el(page, 'Clear').click();
    await page.evaluate(() => window.iaDecodeRelease.shift()());
    await page.waitForFunction(() => window.iaDecodeClosed === 4);
    await phase(page, 'empty');
    assert.ok(await el(page, 'CopyPlain').isDisabled());
    await checks.clean();
  });

  await run('image to ASCII: denied clipboard and fullscreen fallback', desktop, async (page, context) => {
    await remember(context, 'en');
    await page.addInitScript(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('denied')) });
      HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error('denied'));
    });
    const checks = await monitor(page);
    await open(page, base, 'en');
    await el(page, 'Exit').click();
    await upload(page);
    await customSettings(page);
    await waitText(page, 'Art', plainExpected);
    await el(page, 'CopyPlain').click();
    await el(page, 'CopyFallback').waitFor();
    assert.equal(await el(page, 'CopyValue').inputValue(), plainExpected);
    await el(page, 'AnsiColor').check();
    await phase(page, 'ready');
    await el(page, 'CopyAnsi').click();
    await el(page, 'CopyFallback').waitFor();
    const manualAnsi = await el(page, 'CopyValue').inputValue();
    assert.equal(stripAnsi(manualAnsi), plainExpected);
    assert.ok(manualAnsi.startsWith('\x1b[38;2;'));
    await el(page, 'SettingsClose').click();
    await el(page, 'Fullscreen').click();
    await view(page, 'fullscreen');
    assert.equal(await root(page).getAttribute('data-presentation-mode'), 'fallback');
    assert.equal(await el(page, 'Result').textContent(), 'ASCII · 8 × 2\n' + plainExpected);
    await page.keyboard.press('Escape');
    await view(page, 'reveal');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'iaFullscreen');
    await checks.clean();
  });

  await run('image to ASCII: unavailable Canvas', desktop, async (page, context) => {
    await remember(context, 'en');
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    const checks = await monitor(page);
    await open(page, base, 'en', 'degraded');
    assert.equal(await el(page, 'Result').textContent(), 'ASCII · Unavailable');
    await el(page, 'Exit').click();
    await view(page, 'reveal');
    assert.match(await el(page, 'Status').textContent(), /Canvas/);
    assert.ok(await el(page, 'DownloadPlain').isDisabled());
    await checks.clean();
  });

  for (const lang of Object.keys(labels)) {
    await run(`image to ASCII: ${lang} 360px dark touch`, { ...mobile, locale: LOCALES[lang].htmlLang }, async (page, context) => {
      await remember(context, lang);
      await page.addInitScript(() => localStorage.setItem('clover-theme', 'dark'));
      const checks = await monitor(page);
      await open(page, base, lang);
      await compact(page, lang);
      await el(page, 'Exit').tap();
      await el(page, 'Sample').tap();
      await phase(page, 'ready');
      await el(page, 'SettingsToggle').tap();
      await view(page, 'settingsOpen');
      await el(page, '-width').fill('200');
      await el(page, 'AnsiColor').tap();
      await phase(page, 'ready');
      const geometry = await page.evaluate(() => {
        const art = document.getElementById('iaArt');
        return {
          width: innerWidth, documentWidth: document.documentElement.scrollWidth,
          artWidth: art.clientWidth, artScrollWidth: art.scrollWidth,
          theme: document.documentElement.dataset.theme,
        };
      });
      assert.ok(geometry.documentWidth <= geometry.width, JSON.stringify(geometry));
      assert.ok(geometry.artScrollWidth > geometry.artWidth, JSON.stringify(geometry));
      assert.equal(geometry.theme, 'dark');
      await shot(page, artifacts, lang + '-360-dark');
      await el(page, 'SettingsClose').tap();
      await el(page, 'Exit').tap();
      await view(page, 'primary');
      assert.equal(await el(page, 'SettingsToggle').isVisible(), false);
      assert.equal(await el(page, 'Pick').isVisible(), false);
      await checks.clean();
    });
  }

  await run('image to ASCII: no JavaScript CSS panel', { ...desktop, javaScriptEnabled: false }, async (page, context) => {
    await remember(context, 'en');
    await open(page, base, 'en', 'firstLoad');
    await compact(page, 'en', 'firstLoad');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'iaExit');
    await page.keyboard.press('Enter');
    await el(page, 'StaticHelp').waitFor();
    assert.match(await el(page, 'StaticHelp').textContent(), /Enable JavaScript/);
    await shot(page, artifacts, 'no-js');
    await el(page, 'StaticHelp').locator('a[href="#iaExit"]').click();
    await el(page, 'StaticHelp').waitFor({ state: 'hidden' });
    await compact(page, 'en', 'firstLoad');
  });

  await run('image to ASCII: five-language classification and search', desktop, async (page, context) => {
    const terms = { zh: '照片转字符画', tw: '照片轉字符畫', en: 'photo to text art', ko: '사진 문자 그림', ja: '画像文字アート' };
    for (const [lang, term] of Object.entries(terms)) {
      await remember(context, lang);
      const category = await page.goto(base + localizedPath('/tools/fun/', lang));
      assert.equal(category.status(), 200);
      await page.locator(`a.tool-card[href="${path(lang)}"]`).click();
      await view(page, 'primary');
      await page.goto(base + localizedPath('/', lang), { waitUntil: 'load' });
      await page.locator('#toolSearch').fill(term);
      await page.waitForFunction(url => {
        const cards = [...document.querySelectorAll('.tool-card')].filter(card => card.getClientRects().length > 0);
        return cards.length > 0 && cards.length < 10 && cards.some(card => card.getAttribute('href') === url);
      }, path(lang));
      await page.locator(`a.tool-card[href="${path(lang)}"]:visible`).click();
      await view(page, 'primary');
    }
  });

  let previous;
  for (const timezoneId of ['UTC', 'Asia/Shanghai']) {
    await run(`image to ASCII: offline and fixed output in ${timezoneId}`, { ...desktop, timezoneId }, async (page, context) => {
      await remember(context, 'en');
      const checks = await monitor(page);
      await open(page, base, 'en');
      checks.track();
      await context.setOffline(true);
      await el(page, 'Exit').click();
      await el(page, 'Sample').click();
      await phase(page, 'ready');
      const text = await art(page);
      if (previous !== undefined) assert.equal(text, previous);
      previous = text;
      await download(page, 'DownloadPlain', 'image-to-ascii.txt', text);
      await checks.clean();
    });
  }
}
