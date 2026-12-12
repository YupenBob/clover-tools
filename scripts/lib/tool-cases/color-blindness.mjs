import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { snapshotInPage } from '../presentation-check.mjs';

const slug = 'color-blindness';
const labels = {
  zh: ['色觉模拟器', '原图 · 未选择', '模拟 · 未生成', '选择图片', '绿色盲', '使用说明', '设置', '请输入', '色盲滤镜'],
  tw: ['色覺模擬器', '原圖 · 未選擇', '模擬 · 未生成', '選擇圖片', '綠色盲', '使用說明', '設定', '請輸入', '色盲濾鏡'],
  en: ['Color Vision Simulator', 'Original · No image selected', 'Simulation · Not generated', 'Choose image', 'Deuteranopia', 'How to use', 'Settings', 'Enter a 3-', 'color blindness simulator'],
  ko: ['색각 시뮬레이터', '원본 · 선택한 이미지 없음', '시뮬레이션 · 생성 전', '이미지 선택', '녹색맹', '사용 방법', '설정', 'HEX 값을 입력', '색맹 시뮬레이터'],
  ja: ['色覚シミュレーター', '元画像 · 画像未選択', 'シミュレーション · 未生成', '画像を選択', '2型色覚', '使い方', '設定', 'HEX を入力', '色覚多様性チェック'],
};
const path = lang => localizedPath('/tools/fun/color-blindness/', lang);
const el = (page, id) => page.locator('#cb' + id);
const tool = page => page.locator('#colorBlindness');
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, `${slug}-${name}.png`) });
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const desktop = { viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] };
const mobile = { viewport: { width: 360, height: 800 }, colorScheme: 'dark', isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const vectors = {
  protan: ['#6D5F00', '#FFE500'],
  deutan: ['#A39000', '#EFD63A'],
  tritan: ['#FF000F', '#00F7D9'],
};
const red = [255, 0, 0, 255];
const green = [0, 255, 0, 255];
const halfRed = [255, 0, 0, 128];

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
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), ...extra, chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const fixture = (buffer = bands, name = 'bands.png', mimeType = 'image/png') => ({ buffer, name, mimeType });
const bands = png(60, 20, x => x < 20 ? red : x < 40 ? green : halfRed);
const greenImage = png(8, 4, () => green);
const sampleRed = [163, 144, 0, 255];

function waitAttribute(page, name, value) {
  return page.waitForFunction(([attr, expected]) => document.getElementById('colorBlindness').getAttribute(attr) === expected, [name, value]);
}
const view = (page, state) => waitAttribute(page, 'data-presentation-state', state);
const phase = (page, state) => waitAttribute(page, 'data-process', state);

async function monitor(page) {
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  page.on('dialog', async dialog => {
    unexpected.push(dialog.type());
    await dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.cbUnexpected = [];
    document.addEventListener('securitypolicyviolation', event => window.cbUnexpected.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', event => window.cbUnexpected.push(String(event.reason)));
  });
  return async () => {
    assert.deepEqual(unexpected, []);
    assert.deepEqual(await page.evaluate(() => window.cbUnexpected), []);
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
  assert.deepEqual(snapshot.texts.map(row => row.text), labels[lang].slice(1, 3));
  assert.deepEqual(snapshot.interactives.map(row => row.selector), ['a#cbExit']);
  assert.deepEqual(snapshot.surfaces, []);
}

async function readDimensions(page, width, height) {
  await page.waitForFunction(([w, h]) => ['Original', 'Simulated'].every(side => {
    const canvas = document.getElementById(`cb${side}Canvas`);
    return canvas.checkVisibility() && canvas.width === w && canvas.height === h;
  }), [width, height]);
}

async function inputImage(page, file = fixture(), expected = 'ready') {
  await el(page, 'File').setInputFiles(file);
  await phase(page, expected);
}

function pixel(page, id, x, y) {
  return el(page, id + 'Canvas').evaluate((canvas, [x, y]) => [
    ...canvas.getContext('2d').getImageData(x, y, 1, 1).data,
  ], [x, y]);
}

async function point(page, x, y, key = 'Control+Enter') {
  await el(page, 'CoordX').fill(String(x));
  await el(page, 'CoordY').fill(String(y));
  await el(page, 'CoordY').press(key);
}

async function pointerSample(page, side, x, y, touch = false) {
  const position = await el(page, side + 'Canvas').evaluate((canvas, [x, y]) => {
    const bounds = canvas.getBoundingClientRect();
    return { x: bounds.width * (x + 0.5) / canvas.width, y: bounds.height * (y + 0.5) / canvas.height };
  }, [x, y]);
  if (touch) await el(page, side + 'Canvas').tap({ position });
  else await el(page, side + 'Canvas').click({ position });
}

async function assertPair(page, letter, original, simulated) {
  assert.equal(await el(page, 'Hex' + letter + 'Original').textContent(), original);
  assert.equal(await el(page, 'Hex' + letter + 'Simulated').textContent(), simulated);
}

async function assertRatios(page, original, simulated) {
  assert.equal(await el(page, 'RatioOriginal').textContent(), original);
  assert.equal(await el(page, 'RatioSimulated').textContent(), simulated);
}

async function useManual(page) {
  await el(page, 'InputManual').check();
  await el(page, 'HexA').fill(' ff0000 ');
  await el(page, 'HexB').fill('#0f0');
  await assertPair(page, 'A', '#FF0000', '#A39000');
  await assertPair(page, 'B', '#00FF00', '#EFD63A');
  await assertRatios(page, '2.91:1', '2.19:1');
}

async function downloadPng(page, mode, format, width, height, expectedPixels) {
  await el(page, 'ExportFormat').selectOption(format);
  await el(page, 'Prepare').click();
  await page.locator('#cbDownload[href^="blob:"]').waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), el(page, 'Download').click()]);
  assert.equal(download.suggestedFilename(), `color-blindness-${mode}-${format}.png`);
  const directory = await mkdtemp(join(tmpdir(), 'clover-color-png-'));
  try {
    const path = join(directory, download.suggestedFilename());
    await download.saveAs(path);
    const bytes = await readFile(path);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [width, height]);
    const actual = await page.evaluate(async ({ data, points }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))], { type: 'image/png' }));
      try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
      } finally {
        bitmap.close();
      }
    }, { data: bytes.toString('base64'), points: expectedPixels.map(([x, y]) => [x, y]) });
    assert.deepEqual(actual, expectedPixels.map(([, , expected]) => expected));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function verifyMetadata(page, lang, name) {
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('h1').textContent(), name);
  assert.equal(await page.locator('html').getAttribute('lang'), LOCALES[lang].htmlLang);
  assert.equal(new URL(await page.locator('link[rel="canonical"]').getAttribute('href')).pathname, path(lang));
  assert.match(await page.title(), / - CloverTools$/);
  const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll(
    nodes => Object.fromEntries(nodes.map(node => [node.hreflang, new URL(node.href).pathname])),
  );
  for (const [alternate, locale] of Object.entries(LOCALES)) assert.equal(alternates[locale.htmlLang], path(alternate));
  assert.equal(alternates['x-default'], path('zh'));
}

async function imageFile(page, type) {
  return Buffer.from(await page.evaluate(type => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 12;
    const context = canvas.getContext('2d');
    context.fillStyle = '#FF0000';
    context.fillRect(0, 0, 16, 12);
    context.fillStyle = '#00FF00';
    context.fillRect(16, 0, 16, 12);
    return canvas.toDataURL(type, 1).split(',')[1];
  }, type), 'base64');
}

async function drop(page, kind) {
  await el(page, 'Reveal').evaluate((area, { kind, data }) => {
    const dataTransfer = new DataTransfer();
    if (kind === 'remote') dataTransfer.setData('text/uri-list', 'https://example.test/file.png');
    else if (kind === 'local') {
      const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
      dataTransfer.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    } else {
      for (let i = 0; i < 2; i++) dataTransfer.items.add(new File(['x'], i + '.png', { type: 'image/png' }));
    }
    area.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  }, { kind, data: kind === 'local' ? bands.toString('base64') : '' });
}

export async function run({ run, remember, base, artifacts }) {
  for (const [lang, [name, , , pick, deutan, help, settings, invalid]] of Object.entries(labels)) {
    await run(`color vision: ${lang} desktop image, HEX and real PNGs`, { ...desktop, locale: LOCALES[lang].htmlLang }, async (page, context) => {
      await remember(context, lang);
      const clean = await monitor(page);
      await open(page, base, lang);
      await compact(page, lang);
      await verifyMetadata(page, lang, name);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'cbExit');
      await page.keyboard.press('Enter');
      await view(page, 'reveal');
      assert.equal(await el(page, 'Pick').textContent(), pick);
      assert.equal(await el(page, 'HelpHeading').textContent(), help);
      assert.equal(await page.locator('#colorBlindness canvas:visible').count(), 0);
      await inputImage(page);
      await readDimensions(page, 60, 20);
      await pointerSample(page, 'Original', 8, 10);
      assert.equal(await el(page, 'PointB').isChecked(), true);
      await point(page, 28, 10);
      await assertRatios(page, '2.91:1', '2.19:1');
      for (const mode of ['protan', 'tritan', 'deutan']) {
        await el(page, 'Mode-' + mode).check();
        await phase(page, 'ready');
        await assertPair(page, 'A', '#FF0000', vectors[mode][0]);
        await assertPair(page, 'B', '#00FF00', vectors[mode][1]);
        assert.deepEqual(await pixel(page, 'Original', 8, 10), red);
        assert.equal(await el(page, 'ReadingPointB').textContent(), '(28, 10)');
        const overlay = await tool(page).evaluate(root => [...root.querySelectorAll('.cb-marker')].map(
          node => [node.textContent, node.style.left, node.style.top, node.hidden],
        ));
        assert.deepEqual(overlay.slice(0, 2), overlay.slice(2));
      }
      assert.equal(await el(page, 'SimulatedCaption').textContent(), deutan);
      await downloadPng(page, 'deutan', 'simulation', 60, 20, [[8, 10, sampleRed], [28, 10, [239, 214, 58, 255]]]);
      await downloadPng(page, 'deutan', 'comparison', 128, 20, [
        [8, 10, red], [48, 10, [255, 127, 127, 255]], [62, 10, [128, 128, 128, 255]], [76, 10, sampleRed],
      ]);
      await useManual(page);
      assert.equal(await el(page, 'Download').isVisible(), false);
      assert.equal(await page.locator('#colorBlindness canvas:visible').count(), 0);
      await el(page, 'CopyAOriginal').click();
      await page.waitForFunction(async () => (await navigator.clipboard.readText()) === '#FF0000');
      await el(page, 'HexB').fill('red');
      assert.ok((await el(page, 'HexBError').textContent()).includes(invalid));
      assert.equal(await el(page, 'ContrastValues').isVisible(), false);
      assert.equal(await el(page, 'CopyASimulated').isEnabled(), true);
      assert.equal(await el(page, 'Prepare').isDisabled(), true);
      await el(page, 'HexB').fill('00ff00');
      await downloadPng(page, 'deutan', 'comparison', 520, 128, [[0, 0, red], [200, 1, green], [264, 10, sampleRed]]);
      await el(page, 'InputImage').check();
      await assertPair(page, 'B', '#00FF00', '#EFD63A');
      await el(page, 'InputManual').check();
      assert.equal(await el(page, 'HexB').inputValue(), '00ff00');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), el(page, 'Pick').click()]);
      await chooser.setFiles([]);
      assert.equal(await el(page, 'InputImage').isChecked(), true);
      await assertPair(page, 'B', '#00FF00', '#EFD63A');
      await el(page, 'SettingsToggle').click();
      await view(page, 'settingsOpen');
      assert.equal(await el(page, 'SettingsHeading').textContent(), settings);
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'cbSettingsToggle');
      await shot(page, artifacts, lang + '-comparison');
      await page.keyboard.press('Escape');
      await view(page, 'primary');
      assert.equal(await el(page, 'Result').textContent(), deutan + ' · 2.19:1');
      assert.equal(await page.locator('#colorBlindness canvas:visible').count(), 0);
      await el(page, 'Exit').click();
      await el(page, 'Clear').click();
      await phase(page, 'empty');
      await el(page, 'Sample').click();
      await phase(page, 'ready');
      await readDimensions(page, 288, 120);
      assert.equal(await el(page, 'Reveal').locator(`a[href="${localizedPath('/tools/dev/wcag-contrast/', lang)}"]`).count(), 2);
      await clean();
    });
  }

  await run('color vision: format boundaries, EXIF, validation and recovery', desktop, async (page, context) => {
    await remember(context, 'zh');
    const clean = await monitor(page);
    await open(page, base, 'zh');
    await el(page, 'Exit').click();
    for (const [type, filename] of [['image/jpeg', 'photo.jpg'], ['image/webp', 'photo.webp']]) {
      const bytes = await imageFile(page, type);
      await inputImage(page, fixture(bytes, filename, type));
      await readDimensions(page, 32, 12);
      assert.ok((await pixel(page, 'Original', 5, 5))[0] >= 250);
    }
    const jpeg = await imageFile(page, 'image/jpeg');
    const exif6 = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
    await inputImage(page, fixture(Buffer.concat([jpeg.subarray(0, 2), exif6, jpeg.subarray(2)]), 'rotated.jpg', 'image/jpeg'));
    await readDimensions(page, 12, 32);
    assert.ok((await pixel(page, 'Original', 5, 5))[0] >= 250);
    assert.ok((await pixel(page, 'Original', 5, 26))[1] >= 250);

    const oversized = Buffer.from(bands);
    oversized.writeUInt32BE(8193, 16);
    const apng = png(4, 2, () => red, [chunk('acTL', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]))]);
    for (const [bytes, error] of [
      [Buffer.alloc(0), /文件为空/],
      [Buffer.concat([bands.subarray(0, 42)]), /图片已损坏/],
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), /无法识别/],
      [Buffer.from('GIF89a'), /检测到动画/], [apng, /检测到动画/], [oversized, /尺寸限制/],
    ]) {
      await inputImage(page, fixture(greenImage));
      await el(page, 'Prepare').click();
      await el(page, 'Download').waitFor();
      await inputImage(page, fixture(bytes, 'wrong-extension.png'), 'failed');
      assert.match(await el(page, 'Status').textContent(), error);
      assert.equal(await el(page, 'Download').getAttribute('href'), null);
      assert.equal(await el(page, 'OriginalCanvas').isVisible(), false);
      assert.equal(await el(page, 'Prepare').isDisabled(), true);
    }
    await el(page, 'File').evaluate(input => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(16 * 1024 ** 2 + 1)], 'large.png', { type: 'image/png' }));
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await phase(page, 'failed');
    assert.match(await el(page, 'Status').textContent(), /超过 16 MiB/);
    await drop(page, 'remote');
    assert.match(await el(page, 'Status').textContent(), /本地文件/);
    await drop(page, 'multiple');
    assert.match(await el(page, 'Status').textContent(), /一张图片/);
    await drop(page, 'local');
    await phase(page, 'ready');
    await readDimensions(page, 60, 20);
    await inputImage(page, fixture(png(1, 1, () => red), 'single.webp', 'image/webp'));
    await readDimensions(page, 1, 1);
    await point(page, 0, 0, 'Enter');
    await point(page, 0, 0);
    await assertRatios(page, '1.00:1', '1.00:1');
    await point(page, 1, 0, 'Meta+Enter');
    assert.equal(await el(page, 'CoordX').getAttribute('aria-invalid'), 'true');
    assert.match(await el(page, 'CoordX').getAttribute('aria-describedby'), /cbCoordXError/);
    assert.equal(await el(page, 'RatioOriginal').textContent(), '');
    await assertPair(page, 'A', '#FF0000', '#A39000');
    await downloadPng(page, 'deutan', 'simulation', 1, 1, [[0, 0, sampleRed]]);
    await inputImage(page, fixture(png(4096, 1024, () => red), 'wide.png'));
    await readDimensions(page, 2048, 512);
    assert.match(await el(page, 'Dimensions').textContent(), /2048 × 512 px.*4096 × 1024 px/);
    await clean();
  });

  await run('color vision: latest decode and export win, clearing cancels callbacks', desktop, async (page, context) => {
    await remember(context, 'zh');
    const clean = await monitor(page);
    await page.addInitScript(() => {
      const bitmap = window.createImageBitmap;
      window.cbDecodeCount = 0;
      window.cbHoldDecode = true;
      window.createImageBitmap = async (...args) => {
        window.cbDecodeCount++;
        const hold = window.cbHoldDecode;
        window.cbHoldDecode = false;
        const result = await bitmap(...args);
        if (hold) {
          window.cbBitmapClosed = () => result.width === 0 && result.height === 0;
          await new Promise(resolve => { window.cbReleaseDecode = resolve; });
        }
        return result;
      };
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
        const behavior = window.cbEncode;
        window.cbEncode = null;
        if (behavior === 'null') return callback(null);
        return encode.call(this, blob => {
          if (behavior === 'hold') {
            window.cbEncodeCanvasCleared = () => this.width === 0 && this.height === 0;
            window.cbReleaseEncode = () => callback(blob);
          } else callback(blob);
        }, ...args);
      };
    });
    await open(page, base, 'zh');
    await el(page, 'Exit').click();
    await inputImage(page, fixture(), 'loading');
    await page.waitForFunction(() => window.cbReleaseDecode);
    await inputImage(page, fixture(greenImage), 'loading');
    await el(page, 'Mode-tritan').check();
    assert.equal(await page.evaluate(() => window.cbDecodeCount), 1);
    await page.evaluate(() => window.cbReleaseDecode());
    await phase(page, 'ready');
    await readDimensions(page, 8, 4);
    await point(page, 0, 0);
    await assertPair(page, 'A', '#00FF00', '#00F7D9');

    await page.evaluate(() => { window.cbEncode = 'hold'; });
    await el(page, 'Prepare').click();
    await page.waitForFunction(() => window.cbReleaseEncode);
    const staleEncodeOperation = await page.locator('#colorBlindness').getAttribute('data-encode-operation');
    assert.ok(staleEncodeOperation);
    await el(page, 'Mode-deutan').check();
    await phase(page, 'ready');
    await el(page, 'Prepare').click();
    await el(page, 'Download').waitFor();
    const latest = await el(page, 'Download').getAttribute('href');
    await page.evaluate(() => window.cbReleaseEncode());
    await page.waitForFunction(operation => document.getElementById('colorBlindness').getAttribute('data-encode-settled-operation') === operation, staleEncodeOperation);
    assert.equal(await el(page, 'Download').getAttribute('href'), latest);
    assert.equal(await el(page, 'Download').getAttribute('download'), 'color-blindness-deutan-simulation.png');

    await page.evaluate(() => { window.cbEncode = 'null'; });
    await el(page, 'Prepare').click();
    await page.waitForFunction(() => document.getElementById('cbExportStatus').dataset.error === 'true');
    assert.match(await el(page, 'ExportStatus').textContent(), /重试/);
    await assertPair(page, 'A', '#00FF00', '#EFD63A');
    await el(page, 'Prepare').click();
    await el(page, 'Download').waitFor();

    await page.evaluate(() => { window.cbEncode = 'hold'; window.cbReleaseEncode = null; });
    await el(page, 'Prepare').click();
    await page.waitForFunction(() => window.cbReleaseEncode);
    await page.evaluate(() => { window.cbHoldDecode = true; window.cbReleaseDecode = null; });
    await inputImage(page, fixture(), 'loading');
    await page.waitForFunction(() => window.cbReleaseDecode);
    await el(page, 'Clear').click();
    await page.evaluate(() => {
      window.cbReleaseEncode();
      window.cbReleaseDecode();
    });
    await page.waitForFunction(() => window.cbBitmapClosed() && window.cbEncodeCanvasCleared());
    // The submission checks run in promise continuations after resource cleanup.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    await phase(page, 'empty');
    assert.equal(await el(page, 'Result').textContent(), labels.zh[2]);
    assert.equal(await el(page, 'Download').getAttribute('href'), null);
    assert.equal(await page.locator('#colorBlindness canvas:visible').count(), 0);
    await clean();
  });

  await run('color vision: canvas, clipboard and fullscreen permission failures', desktop, async (page, context) => {
    await remember(context, 'zh');
    const clean = await monitor(page);
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
      Element.prototype.requestFullscreen = () => Promise.reject(new Error('denied'));
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });
    });
    await open(page, base, 'zh', 'degraded');
    assert.equal(await tool(page).getAttribute('data-presentation-degraded'), '');
    await page.keyboard.press('F2');
    await view(page, 'settingsOpen');
    assert.equal(await el(page, 'Backdrop-black').evaluate(node => node.matches(':disabled')), true);
    assert.equal(await el(page, 'BackdropUnavailable').isVisible(), true);
    await page.keyboard.press('F2');
    await view(page, 'degraded');
    await el(page, 'Exit').click();
    await view(page, 'reveal');
    assert.equal(await el(page, 'Pick').isDisabled(), true);
    await useManual(page);
    assert.equal(await el(page, 'Prepare').isDisabled(), true);
    await el(page, 'CopyAOriginal').click();
    await page.waitForFunction(() => document.getElementById('cbCopyValue').value === '#FF0000');
    assert.equal(await el(page, 'CopyValue').inputValue(), '#FF0000');
    assert.equal(await el(page, 'CopyValue').evaluate(node => node.readOnly), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'cbCopyAOriginal');
    await el(page, 'Fullscreen').click();
    await view(page, 'fullscreen');
    await waitAttribute(page, 'data-presentation-mode', 'fallback');
    assert.deepEqual((await page.evaluate(snapshotInPage)).interactives.map(row => row.selector), ['a#cbExit']);
    await page.keyboard.press('Escape');
    await view(page, 'reveal');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'cbFullscreen');
    assert.equal(await el(page, 'FullscreenNotice').isVisible(), true);
    assert.equal(await el(page, 'HexB').inputValue(), '#0f0');
    await clean();
  });

  for (const lang of Object.keys(labels)) {
    await run(`color vision: ${lang} 360px dark touch layout`, { ...mobile, locale: LOCALES[lang].htmlLang }, async (page, context) => {
      await remember(context, lang);
      await page.addInitScript(() => localStorage.setItem('clover-theme', 'dark'));
      const clean = await monitor(page);
      await open(page, base, lang);
      await compact(page, lang);
      await el(page, 'Exit').tap();
      await view(page, 'reveal');
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await el(page, 'Sample').tap();
      await phase(page, 'ready');
      await pointerSample(page, 'Original', 270, 60, true);
      assert.equal(await el(page, 'HexAOriginal').textContent(), '#FF7F7F');
      await el(page, 'SettingsToggle').tap();
      await view(page, 'settingsOpen');
      await el(page, 'Backdrop-black').tap();
      await el(page, 'SettingsClose').tap();
      await view(page, 'reveal');
      await phase(page, 'ready');
      assert.equal(await el(page, 'HexAOriginal').textContent(), '#800000');
      await el(page, 'Mode-tritan').tap();
      await phase(page, 'ready');
      await el(page, 'ExportFormat').selectOption('comparison');
      await el(page, 'Prepare').tap();
      await el(page, 'Download').waitFor();

      const geometry = await tool(page).evaluate(root => {
        const controls = ['Exit', 'Pick', 'SettingsToggle', 'Fullscreen'].map(id => {
          const { width, height } = root.querySelector('#cb' + id).getBoundingClientRect();
          return Math.min(width, height);
        });
        const original = root.querySelector('#cbOriginalCanvas').getBoundingClientRect();
        const simulated = root.querySelector('#cbSimulatedCanvas').getBoundingClientRect();
        return {
          controls, stacked: original.bottom <= simulated.top, sameWidth: original.width === simulated.width,
          scrollWidth: document.documentElement.scrollWidth, width: innerWidth,
        };
      });
      assert.ok(geometry.scrollWidth <= geometry.width, JSON.stringify(geometry));
      assert.ok(geometry.controls.every(size => size >= 44));
      assert.ok(geometry.stacked && geometry.sameWidth);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      assert.equal(await el(page, 'HexAOriginal').textContent(), '#800000');
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await shot(page, artifacts, lang + '-360-dark');
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => {
        const exit = document.getElementById('cbExit');
        return document.activeElement === exit && getComputedStyle(exit).outlineStyle !== 'none';
      }), true);
      await clean();
    });
  }

  await run('color vision: no JavaScript static panel and return', { ...desktop, javaScriptEnabled: false }, async (page, context) => {
    await remember(context, 'zh');
    await open(page, base, 'zh', 'firstLoad');
    await compact(page, 'zh', 'firstLoad');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'cbExit');
    await page.keyboard.press('Enter');
    await el(page, 'StaticHelp').waitFor();
    assert.match(await el(page, 'StaticHelp').textContent(), /2\.91:1.*2\.19:1/s);
    await shot(page, artifacts, 'no-js');
    await el(page, 'StaticHelp').locator('a[href="#cbExit"]').click();
    await el(page, 'StaticHelp').waitFor({ state: 'hidden' });
    await compact(page, 'zh', 'firstLoad');
  });

  await run('color vision: pointer reveal, settings and native fullscreen return', desktop, async (page, context) => {
    await remember(context, 'zh');
    const clean = await monitor(page);
    await open(page, base, 'zh');
    await page.mouse.move(20, 20);
    await view(page, 'reveal');
    await el(page, 'Sample').click();
    await phase(page, 'ready');
    await el(page, 'Fullscreen').click();
    await view(page, 'fullscreen');
    await page.waitForFunction(() => document.fullscreenElement === document.getElementById('colorBlindness')
      || document.getElementById('cbLive').textContent.includes('原生全屏'));
    assert.equal(await page.locator('#colorBlindness canvas:visible').count(), 0);
    if (await page.evaluate(() => Boolean(document.fullscreenElement))) await page.evaluate(() => document.exitFullscreen());
    else await el(page, 'Exit').click();
    await view(page, 'reveal');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'cbFullscreen');
    assert.equal(await el(page, 'SimulatedCanvas').isVisible(), true);
    await clean();
  });

  const clockResults = [];
  for (const [timezoneId, time] of [
    ['Pacific/Kiritimati', '2026-12-11T09:59:58Z'], ['Pacific/Honolulu', '2026-12-12T09:59:58Z'],
  ]) {
    await run(`color vision: offline CSP and midnight in ${timezoneId}`, { ...desktop, timezoneId }, async (page, context) => {
      await remember(context, 'zh');
      const clean = await monitor(page);
      await page.clock.install({ time: new Date(time) });
      await open(page, base, 'zh');
      await page.waitForLoadState('networkidle');
      const requests = [];
      page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
      await context.setOffline(true);
      await el(page, 'Exit').click();
      await inputImage(page);
      await pointerSample(page, 'Simulated', 8, 10);
      await point(page, 28, 10);
      await downloadPng(page, 'deutan', 'comparison', 128, 20, [[0, 0, red], [68, 0, sampleRed]]);
      const texts = () => Promise.all([el(page, 'Source').textContent(), el(page, 'Result').textContent(), el(page, 'Download').getAttribute('download')]);
      const before = await texts();
      await page.clock.setSystemTime(new Date(time));
      const day = await page.evaluate(() => new Date().getDate());
      await page.clock.fastForward(5000);
      assert.notEqual(await page.evaluate(() => new Date().getDate()), day);
      assert.deepEqual(await texts(), before);
      clockResults.push(before);
      assert.deepEqual(requests, []);
      await clean();
    });
  }
  assert.deepEqual(clockResults[0], clockResults[1]);

  await run('color vision: five-language search and classification', desktop, async (page, context) => {
    const clean = await monitor(page);
    for (const [lang, [name, , , , , , , , term]] of Object.entries(labels)) {
      await remember(context, lang);
      const category = await page.goto(base + localizedPath('/tools/fun/', lang));
      assert.equal(category.status(), 200);
      const categoryLink = page.locator(`a.tool-card[href="${path(lang)}"]`);
      await categoryLink.click();
      await view(page, 'primary');
      assert.equal(await page.locator('h1').textContent(), name);
      await page.goto(base + localizedPath('/', lang), { waitUntil: 'load' });
      await page.locator('#toolSearch').fill(term);
      await page.waitForFunction(url => {
        const cards = [...document.querySelectorAll('.tool-card')].filter(card => card.getClientRects().length > 0);
        return cards.length > 0 && cards.length < 10 && cards.some(card => card.getAttribute('href') === url);
      }, path(lang));
      await page.locator(`a.tool-card[href="${path(lang)}"]:visible`).click();
      await view(page, 'primary');
      assert.equal(new URL(page.url()).pathname, path(lang));
      await clean();
    }
  });
}
