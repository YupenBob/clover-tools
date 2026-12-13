import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { snapshotInPage } from '../presentation-check.mjs';

const path = lang => localizedPath('/tools/dev/favicon-generator/', lang);
const labels = {
  zh: ['原图', '未选择', '结果', '尚未生成', '站点图标生成'],
  tw: ['原圖', '未選擇', '結果', '尚未生成', '站點圖標生成'],
  en: ['Source', 'No image', 'Results', 'Not generated', 'Favicon Generator'],
  ko: ['원본', '선택 안 함', '결과', '생성 전', '파비콘 생성기'],
  ja: ['元画像', '未選択', '出力', '未生成', 'ファビコン作成'],
};
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const sizes = [16, 32, 48, 180, 192, 512];
const names = [
  'favicon-16x16.png', 'favicon-32x32.png', 'favicon-48x48.png',
  'apple-touch-icon.png', 'icon-192x192.png', 'icon-512x512.png',
];
const markup = sizes.map((size, i) => size === 180
  ? '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">'
  : `<link rel="icon" type="image/png" sizes="${size}x${size}" href="/${names[i]}">`).join('\n');
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ink = [35, 122, 85, 255];
const paper = [161, 178, 195, 255];
const svgStart = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60">';
const gradient = svgStart + '<title>discard</title><defs><linearGradient id="leaf"><stop offset="0" stop-color="#258"/><stop offset="1" stop-color="#FFD000"/></linearGradient></defs><rect width="120" height="60" fill="url(#leaf)"/></svg>';
const fg = (page, name) => page.locator('#fg' + name);
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, `favicon-generator-${name}.png`) });

function u32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}
function chunk(name, data = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
}
function makePng(width = 64, height = 48, extra = Buffer.alloc(0)) {
  const header = Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => ink).flat())]);
  return Buffer.concat([
    signature, chunk('IHDR', header), extra, chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND'),
  ]);
}
const sourcePng = makePng();
const file = (buffer, name = 'logo.png', mimeType = 'image/png') => ({ buffer, name, mimeType });
const svg = text => file(Buffer.from(text), 'logo.svg', 'image/svg+xml');

async function open(page, base, lang) {
  const url = base + path(lang);
  await page.route(url, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('dialog', async dialog => {
    issues.push(dialog.type());
    await dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.fgBrowserIssues = [];
    addEventListener('securitypolicyviolation', event => window.fgBrowserIssues.push(event.violatedDirective));
    addEventListener('unhandledrejection', () => window.fgBrowserIssues.push('unhandled rejection'));
  });
  const response = await page.goto(url, { waitUntil: 'load' });
  assert.equal(response?.status(), 200);
  assert.equal(response.headers()['content-security-policy'], csp);
  return async () => {
    assert.deepEqual(issues, []);
    assert.deepEqual(await page.evaluate(() => window.fgBrowserIssues ?? []), []);
  };
}

const view = (page, state) => page.waitForFunction(value =>
  document.querySelector('#faviconGenerator').dataset.presentationState === value, state);
const waitProcess = (page, state) => page.waitForFunction(value =>
  document.querySelector('#faviconGenerator').dataset.process === value, state);
const choose = (page, item = file(sourcePng)) => fg(page, 'File').setInputFiles(item);
const generate = async page => {
  await fg(page, 'Generate').click();
  await waitProcess(page, 'ready');
};
const noResults = async page => {
  assert.equal(await page.locator('#fgPreviewGrid img').count(), 0);
  assert.equal(await fg(page, 'DownloadAll').isVisible(), false);
  assert.equal(await fg(page, 'Copy').isDisabled(), true);
  assert.equal(await fg(page, 'Markup').inputValue(), '');
};
const fit = async page => assert.equal(await page.evaluate(() =>
  document.documentElement.scrollWidth <= innerWidth + 1), true, 'viewport overflows horizontally');

async function settings(page, radius = '50', padding = '10') {
  await fg(page, 'SettingsToggle').click();
  await view(page, 'settingsOpen');
  assert.equal(await fg(page, 'Color').isDisabled(), true);
  await fg(page, 'Background').selectOption('solid');
  await fg(page, 'Color').fill(' #a1b2c3 ');
  await fg(page, 'Radius').fill(radius);
  await fg(page, 'Padding').fill(padding);
  await fg(page, 'Apply').click();
}

function checkPng(bytes, size) {
  assert.deepEqual(bytes.subarray(0, 8), signature);
  assert.equal(bytes.subarray(12, 16).toString(), 'IHDR');
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
  assert.equal(bytes.subarray(-8, -4).toString(), 'IEND');
}

async function saveIcon(page, i, trigger = () => page.locator('#fgPreviewGrid a[download]').nth(i).click()) {
  const [download] = await Promise.all([page.waitForEvent('download'), trigger()]);
  assert.equal(download.suggestedFilename(), names[i]);
  assert.equal(await download.failure(), null);
  const bytes = await readFile(await download.path());
  checkPng(bytes, sizes[i]);
  return bytes;
}

async function pixels(page, bytes, locations) {
  return page.evaluate(async ({ png, locations }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(png)], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return locations.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  }, { png: [...bytes], locations });
}

async function compact(page, language, expectedSource, expectedResult) {
  const [s, emptySource, r, emptyResult] = labels[language];
  const snapshot = await page.evaluate(snapshotInPage);
  assert.deepEqual(snapshot.texts.map(item => item.text), [`${s} · ${expectedSource ?? emptySource}`, `${r} · ${expectedResult ?? emptyResult}`]);
  assert.ok(['firstLoad', 'primary', 'degraded', 'fullscreen'].includes(snapshot.state));
  assert.deepEqual(snapshot.surfaces, []);
  assert.deepEqual(snapshot.interactives.map(item => item.selector), ['a#fgExit']);
  assert.ok(snapshot.interactives[0].rect.w >= 44 && snapshot.interactives[0].rect.h >= 44);
  assert.equal(await page.locator('#faviconGenerator img, #faviconGenerator canvas').count(), 0);
}

export async function run({ run, remember, base, artifacts }) {
  for (const lang of Object.keys(labels)) {
    await run(`favicon ${lang} desktop keyboard, links and download`, {
      viewport: { width: 1440, height: 1000 }, locale: LOCALES[lang].htmlLang,
      timezoneId: lang === 'ja' ? 'Asia/Tokyo' : 'America/Los_Angeles',
    }, async (page, context) => {
      await remember(context, lang);
      const clean = await open(page, base, lang);
      await view(page, 'primary');
      assert.equal(await page.locator('html').getAttribute('lang'), LOCALES[lang].htmlLang);
      assert.equal(await page.locator('h1').textContent(), labels[lang][4]);
      const alternates = await page.locator('head link[hreflang]').evaluateAll(items =>
        Object.fromEntries(items.map(link => [link.hreflang, new URL(link.href).pathname])));
      for (const [id, locale] of Object.entries(LOCALES)) {
        assert.equal(alternates[locale.hreflang ?? locale.htmlLang], path(id));
      }
      await compact(page, lang);
      await page.keyboard.press('Tab');
      assert.equal(await fg(page, 'Exit').evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
      await page.keyboard.press('Enter');
      await view(page, 'reveal');
      await choose(page);
      await waitProcess(page, 'source-ready');
      assert.equal(await fg(page, 'Source').textContent(), labels[lang][0] + ' · PNG · 64 × 48 px');
      await settings(page);
      await view(page, 'reveal');
      await page.clock.setFixedTime(new Date('2026-12-13T23:59:59.900Z'));
      await page.keyboard.press('Control+Enter');
      await waitProcess(page, 'ready');
      assert.equal(await fg(page, 'Markup').inputValue(), markup);
      assert.deepEqual(await fg(page, 'PreviewGrid').locator('a').evaluateAll(links => links.map(link => link.download)), names);
      await page.waitForFunction(() => [...document.querySelectorAll('#fgPreviewGrid img')].every(img => img.complete && img.naturalWidth));
      assert.deepEqual(await fg(page, 'PreviewGrid').locator('img').evaluateAll(images => images.map(img =>
        [img.getBoundingClientRect().width, img.naturalWidth])), [[16, 16], [32, 32], [48, 48], [64, 180], [64, 192], [64, 512]]);
      assert.deepEqual(await fg(page, 'PreviewGrid').locator('li').evaluateAll(cards =>
        cards.map(card => Boolean(card.querySelector('.fg-upscale')))), [false, false, false, true, true, true]);
      await saveIcon(page, 1);
      await page.clock.setFixedTime(new Date('2026-12-14T00:00:00.100Z'));
      await page.keyboard.press('Escape');
      await compact(page, lang, 'PNG · 64 × 48 px', '6 PNG');
      await fg(page, 'Exit').press('Enter');
      assert.equal(await fg(page, 'Markup').inputValue(), markup);
      if (lang === 'zh') await shot(page, artifacts, 'desktop-results');
      await clean();
    });

    await run(`favicon ${lang} 360px dark touch and focus`, {
      viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true,
      colorScheme: 'dark', locale: LOCALES[lang].htmlLang,
    }, async (page, context) => {
      await remember(context, lang);
      const clean = await open(page, base, lang);
      await view(page, 'primary');
      await fit(page);
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await fg(page, 'Exit').tap();
      await view(page, 'reveal');
      const filename = '파비콘ファビコンLogo'.repeat(15) + '.png';
      await choose(page, file(sourcePng, filename));
      await waitProcess(page, 'source-ready');
      assert.equal(await fg(page, 'SourceName').textContent(), filename);
      await fit(page);
      await fg(page, 'SettingsToggle').tap();
      assert.equal(await fg(page, 'Color').isDisabled(), true);
      assert.equal(await fg(page, 'Background').evaluate(el => el === document.activeElement), true);
      await fg(page, 'Padding').fill('26');
      await fg(page, 'Apply').tap();
      assert.equal(await fg(page, 'Padding').getAttribute('aria-invalid'), 'true');
      assert.equal(await fg(page, 'Padding').evaluate(el => el === document.activeElement), true);
      await fit(page);
      if (lang === 'ja') await shot(page, artifacts, 'mobile-dark-settings');
      await page.keyboard.press('Escape');
      await view(page, 'reveal');
      assert.equal(await fg(page, 'SettingsToggle').evaluate(el => el === document.activeElement), true);
      await fg(page, 'Generate').tap();
      await waitProcess(page, 'ready');
      await fit(page);
      const dark = await page.evaluate(() => {
        const matte = document.querySelector('.fg-matte');
        const a = getComputedStyle(matte, '::before').backgroundColor;
        const b = getComputedStyle(matte, '::after').backgroundColor;
        return { checker: [a, b], scheme: getComputedStyle(matte).colorScheme };
      });
      assert.deepEqual(dark, { checker: ['rgb(80, 82, 78)', 'rgb(41, 43, 40)'], scheme: 'dark' });
      if (lang === 'ko') await shot(page, artifacts, 'mobile-dark-results');
      await fg(page, 'Clear').tap();
      await waitProcess(page, 'empty');
      await noResults(page);
      await page.keyboard.press('F2');
      assert.equal(await fg(page, 'Padding').inputValue(), '10');
      await page.keyboard.press('F2');
      await view(page, 'reveal');
      await clean();
    });
  }

  await run('favicon no JavaScript static help opens and closes', { javaScriptEnabled: false }, async (page, context) => {
    await remember(context, 'zh');
    await open(page, base, 'zh');
    await view(page, 'firstLoad');
    await compact(page, 'zh');
    await fg(page, 'Exit').click();
    await fg(page, 'StaticHelp').waitFor({ state: 'visible' });
    assert.equal(await fg(page, 'Reveal').isVisible(), false);
    await shot(page, artifacts, 'no-script-help');
    await fg(page, 'StaticHelp').locator('a').click();
    await fg(page, 'StaticHelp').waitFor({ state: 'hidden' });
    await view(page, 'firstLoad');
    await compact(page, 'zh');
  });

  await run('favicon PNG pixels, actual files, clipboard and batch download', {}, async (page, context) => {
    await remember(context, 'en');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const clean = await open(page, base, 'en');
    await view(page, 'primary');
    await page.mouse.move(120, 90);
    await view(page, 'reveal');
    await choose(page);
    await waitProcess(page, 'source-ready');
    await settings(page);
    await generate(page);
    for (let i = 0; i < sizes.length; i++) {
      const bytes = await saveIcon(page, i);
      const center = sizes[i] / 2;
      assert.deepEqual(await pixels(page, bytes, [[0, 0], [center, 2], [center, center]]), [
        [0, 0, 0, 0], paper, ink,
      ]);
      if (sizes[i] === 32) {
        assert.deepEqual(await pixels(page, bytes, [[16, 6], [16, 7], [16, 24], [16, 25], [3, 16], [4, 16]]),
          [paper, ink, ink, paper, paper, ink]);
      }
    }
    const firstLink = fg(page, 'PreviewGrid').locator('a').first();
    await firstLink.focus();
    await page.keyboard.press('F2');
    await view(page, 'settingsOpen');
    assert.equal(await page.locator('#faviconGenerator img').count(), 0);
    await page.keyboard.press('Escape');
    await view(page, 'reveal');
    assert.equal(await firstLink.evaluate(el => el === document.activeElement), true);
    await fg(page, 'Copy').click();
    await page.waitForFunction(() => document.querySelector('#fgReceipt').textContent === 'HTML links copied.');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), markup);
    await page.evaluate(() => {
      window.fgDownloads = [];
      document.addEventListener('click', event => {
        const link = event.target.closest('#fgPreviewGrid a[download]');
        if (!link) return;
        window.fgDownloads.push(link.download);
        if (window.fgDownloads.length > 1) event.preventDefault();
      });
    });
    await saveIcon(page, 0, () => fg(page, 'DownloadAll').click());
    assert.deepEqual(await page.evaluate(() => window.fgDownloads), names);
    assert.match(await fg(page, 'Receipt').textContent(), /^Downloads requested from the browser\./);
    assert.equal(await fg(page, 'PreviewGrid').locator('a:visible').count(), 6);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async () => { throw new Error('denied'); } },
    }));
    await fg(page, 'Copy').click();
    await page.waitForFunction(() => document.querySelector('#fgReceipt').textContent.includes('copy manually'));
    assert.deepEqual(await fg(page, 'Markup').evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]), [true, 0, markup.length]);
    await clean();
  });

  await run('favicon JPG, WebP, gradient SVG and invalid input recovery', {}, async (page, context) => {
    await remember(context, 'en');
    const clean = await open(page, base, 'en');
    await view(page, 'primary');
    await fg(page, 'Exit').click();
    for (const [label, mimeType] of [['JPG', 'image/jpeg'], ['WebP', 'image/webp']]) {
      const data = await page.evaluate(type => {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 48;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#237a55';
        ctx.fillRect(0, 0, 64, 48);
        return canvas.toDataURL(type);
      }, mimeType);
      assert.ok(data.startsWith('data:' + mimeType));
      const bytes = Buffer.from(data.split(',')[1], 'base64');
      // A minimal APP1 EXIF tag declares orientation 6 (90° clockwise).
      const orientation = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000', 'hex');
      const input = label === 'JPG' ? Buffer.concat([bytes.subarray(0, 2), orientation, bytes.subarray(2)]) : bytes;
      await choose(page, file(input, 'disguised.txt', 'text/plain'));
      await waitProcess(page, 'source-ready');
      const dimensions = label === 'JPG' ? '48 × 64' : '64 × 48';
      assert.equal(await fg(page, 'Source').textContent(), `Source · ${label} · ${dimensions} px`);
      await generate(page);
      await saveIcon(page, 2);
    }
    await choose(page, svg(gradient));
    await waitProcess(page, 'source-ready');
    assert.equal(await fg(page, 'Source').textContent(), 'Source · SVG · 512 × 256 px');
    await generate(page);
    assert.equal(await page.locator('.fg-upscale').count(), 0);
    const vector = await saveIcon(page, 5);
    const [outside, left, right] = await pixels(page, vector, [[256, 40], [110, 256], [400, 256]]);
    assert.deepEqual(outside, [0, 0, 0, 0]);
    assert.ok(left[2] > right[2] && right[0] > left[0]);
    assert.equal(left[3], 255);
    assert.equal(right[3], 255);

    const requests = [];
    page.on('request', request => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    for (const [fixture, error] of [
      [file(Buffer.alloc(0)), /file is empty/],
      [file(Buffer.from('plain text pretending to be a PNG')), /Unsupported format/],
      [file(sourcePng.subarray(0, 40)), /damaged or incomplete/],
      [file(makePng(8193, 1)), /declared dimensions/],
      [file(makePng(1, 1, chunk('acTL', Buffer.alloc(8)))), /Animated images/],
      [svg(svgStart + '<path></svg>'), /could not be used/],
      [svg(svgStart + '<image href="https://example.invalid/image.png"/></svg>'), /could not be used/],
      [svg(svgStart + '<rect width="120" height="60" onclick=""/></svg>'), /could not be used/],
      [svg(svgStart + '<rect fill="url(#missing)"/></svg>'), /could not be used/],
      [svg(svgStart + '<metadata><script/></metadata></svg>'), /could not be used/],
      [svg(svgStart + '<rect fill="url(https://example.invalid/paint)"/></svg>'), /could not be used/],
      [svg(gradient.replace('<svg ', '<svg width="120" ')), /width and height/],
      [svg(svgStart + '<g>'.repeat(33) + '</g>'.repeat(33) + '</svg>'), /32 nesting levels/],
      [svg(svgStart + '<path/>'.repeat(2000) + '</svg>'), /2,000 elements/],
      [svg(svgStart + '<!--' + ' '.repeat(256 * 1024) + '--></svg>'), /256 KiB/],
    ]) {
      await choose(page, fixture);
      await page.waitForFunction(pattern => new RegExp(pattern).test(document.querySelector('#fgFeedback').textContent), error.source);
      assert.equal(await fg(page, 'Generate').isDisabled(), true);
      await noResults(page);
    }
    assert.deepEqual(requests, []);
    await fg(page, 'Drop').evaluate(element => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['one'], 'one.png'));
      dataTransfer.items.add(new File(['two'], 'two.png'));
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    });
    assert.match(await fg(page, 'Feedback').textContent(), /one image at a time/);
    await fg(page, 'Sample').click();
    await waitProcess(page, 'source-ready');
    await generate(page);
    await clean();
  });

  await run('favicon stale decode, stale encodes and empty Blob recovery', {}, async (page, context) => {
    await remember(context, 'en');
    const clean = await open(page, base, 'en');
    await view(page, 'primary');
    await fg(page, 'Exit').click();
    await page.evaluate(() => {
      const decode = window.createImageBitmap.bind(window);
      window.createImageBitmap = async (...args) => {
        const bitmap = await decode(...args);
        if (bitmap.width !== 64) return bitmap;
        return new Promise(resolve => {
          window.fgReleaseDecode = () => resolve(bitmap);
        });
      };
    });
    await choose(page);
    await page.waitForFunction(() => Boolean(window.fgReleaseDecode));
    const staleDecodeOperation = await page.locator('#faviconGenerator').getAttribute('data-decode-operation');
    await choose(page, file(makePng(24, 12), 'new.png'));
    await waitProcess(page, 'source-ready');
    await page.evaluate(() => window.fgReleaseDecode());
    await page.waitForFunction(operation => document.querySelector('#faviconGenerator').getAttribute('data-decode-settled-operation') === operation, staleDecodeOperation);
    assert.equal(await fg(page, 'SourceName').textContent(), 'new.png');

    await page.evaluate(() => {
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
        if (this.width !== 16 || !window.fgGate) return encode.call(this, callback, ...args);
        if (window.fgGate === 'empty') return callback(null);
        return encode.call(this, blob => { window.fgReleaseEncode = () => callback(blob); }, ...args);
      };
    });
    for (const invalidate of [
      async () => choose(page, file(makePng(24, 12), 'replaced.png')),
      async () => settings(page, '15', '14'),
      async () => fg(page, 'Clear').click(),
    ]) {
      await page.evaluate(() => { window.fgGate = 'hold'; window.fgReleaseEncode = null; });
      await fg(page, 'Generate').click();
      await page.waitForFunction(() => Boolean(window.fgReleaseEncode));
      const staleEncodeOperation = await page.locator('#faviconGenerator').getAttribute('data-encode-operation');
      assert.equal(await fg(page, 'Generate').isDisabled(), true);
      await invalidate();
      await page.waitForFunction(() => !['generating', 'decoding'].includes(document.querySelector('#faviconGenerator').dataset.process));
      await page.evaluate(() => { window.fgGate = ''; window.fgReleaseEncode(); });
      await page.waitForFunction(operation => document.querySelector('#faviconGenerator').getAttribute('data-encode-settled-operation') === operation, staleEncodeOperation);
      await noResults(page);
    }
    await choose(page, file(makePng(24, 12), 'retry.png'));
    await waitProcess(page, 'source-ready');
    await page.evaluate(() => { window.fgGate = 'empty'; });
    await fg(page, 'Generate').click();
    await waitProcess(page, 'error');
    assert.match(await fg(page, 'Feedback').textContent(), /complete PNG set/);
    assert.equal(await fg(page, 'Generate').isDisabled(), false);
    await noResults(page);
    await page.evaluate(() => { window.fgGate = ''; });
    await generate(page);
    await clean();
  });

  await run('favicon offline with fullscreen denied and preview detachment', {}, async (page, context) => {
    await remember(context, 'en');
    await page.addInitScript(() => {
      HTMLElement.prototype.requestFullscreen = async () => { throw new Error('denied'); };
    });
    const clean = await open(page, base, 'en');
    await view(page, 'primary');
    await fg(page, 'Exit').press('Enter');
    await page.waitForLoadState('networkidle');
    await context.setOffline(true);
    const requests = [];
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
    await fg(page, 'Sample').click();
    await waitProcess(page, 'source-ready');
    await generate(page);
    await saveIcon(page, 5);
    await fg(page, 'Fullscreen').click();
    await view(page, 'fullscreen');
    await page.waitForFunction(() => document.querySelector('#faviconGenerator').dataset.presentationDegraded === 'fullscreen');
    assert.equal(await page.locator('#faviconGenerator').getAttribute('data-presentation-mode'), 'fallback');
    await compact(page, 'en', 'PNG · 64 × 48 px', '6 PNG');
    await page.keyboard.press('Escape');
    await view(page, 'reveal');
    assert.equal(await fg(page, 'Fullscreen').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.locator('#fgPreviewGrid img').count(), 6);
    assert.equal(await fg(page, 'FullscreenNotice').isVisible(), true);
    assert.equal(await fg(page, 'Markup').inputValue(), markup);
    assert.deepEqual(requests, []);
    await clean();
  });

  await run('favicon Canvas unavailable remains a compact degraded view', {}, async (page, context) => {
    await remember(context, 'en');
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    const clean = await open(page, base, 'en');
    await view(page, 'degraded');
    await compact(page, 'en');
    assert.match(await fg(page, 'Live').textContent(), /Canvas 2D is unavailable/);
    await fg(page, 'Exit').press('Enter');
    await view(page, 'reveal');
    assert.equal(await fg(page, 'Capability').isVisible(), true);
    assert.equal(await fg(page, 'Sample').isDisabled(), true);
    await choose(page);
    await waitProcess(page, 'source-ready');
    assert.equal(await fg(page, 'Generate').isDisabled(), true);
    await clean();
  });
}
