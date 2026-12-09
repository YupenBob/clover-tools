import pngjs from 'pngjs';

const ROUTE = '/tools/dev/image-to-base64/';
const PINNED = new Date('2026-12-09T12:00:00Z');
const CAPTION_PREVIEW = 'Base64 结果区显示数据文本、大小统计和图片预览。';
const ALT_PREVIEW = CAPTION_PREVIEW;
const CAPTION_COMPARISON = '对照表列出两种请求体的字节数和上限判定。';
const ALT_COMPARISON = CAPTION_COMPARISON;
export const LIMIT = 1900;
export const PREFIX = 'data:image/png;base64,';

export function samplePng() {
  const png = new pngjs.PNG({ width: 32, height: 16 });
  let seed = 42;
  for (let index = 0; index < png.data.length; index++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    png.data[index] = index % 4 === 3 ? 255 : seed >>> 24;
  }
  return pngjs.PNG.sync.write(png, { colorType: 2 });
}

/**
 * 本地演示端点：用请求拦截冒充一个「按实收请求体字节数判定 413」的上传接口。
 * 用例闸门不允许用例自己起服务，所以端点行为放在拦截层；
 * 计数对象仍是浏览器实际发出的那份请求体（Node 侧读 postDataBuffer）。
 */
async function installEndpoint(page, limit) {
  const received = [];
  await page.route('**/upload-probe/**', async (route) => {
    const request = route.request();
    const bytes = (request.postDataBuffer() ?? Buffer.alloc(0)).length;
    const status = bytes > limit ? 413 : 200;
    received.push({ bytes, status, contentType: request.headers()['content-type'] ?? '' });
    await route.fulfill({
      status,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ bytes, limit, status }),
    });
  });
  return received;
}

/** 让浏览器用真实的表单提交发出 multipart 请求，读回端点实收字节数与状态。 */
async function submitForm(page) {
  await page.evaluate(() => {
    const picked = document.querySelector('#i2bFile');
    const transfer = new DataTransfer();
    transfer.items.add(picked.files[0]);
    const form = document.createElement('form');
    form.id = 'upload-probe-form';
    form.method = 'POST';
    form.action = '/upload-probe/upload';
    form.enctype = 'multipart/form-data';
    const field = document.createElement('input');
    field.type = 'file';
    field.name = 'file';
    field.files = transfer.files;
    form.append(field);
    document.body.append(form);
  });
  const [response] = await Promise.all([
    page.waitForNavigation({ waitUntil: 'load' }),
    page.evaluate(() => document.querySelector('#upload-probe-form').requestSubmit()),
  ]);
  if (!response) throw new Error('表单提交没有得到响应');
  const payload = JSON.parse(await response.text());
  return { status: response.status(), bytes: payload.bytes };
}

/** 在页面里按同一张图算出紧凑 JSON 请求体的实际字节数（只做序列化与计数，不发请求）。 */
async function measureJsonBody(page) {
  return page.evaluate(() => {
    const base64 = document.querySelector('#i2bOutput').value.split(',')[1];
    return new TextEncoder().encode(JSON.stringify({ image: base64 })).length;
  });
}

export async function convertSample(page, png) {
  await page.locator('#i2bFile').setInputFiles({
    name: 'sample.png', mimeType: 'image/png', buffer: png,
  });
  await page.locator('#i2bBtn').click();
  const preview = page.locator('#i2bPreview img');
  await preview.waitFor({ state: 'visible' });
  await preview.evaluate(image => image.decode());
  const output = page.locator('#i2bOutput');
  if (await output.inputValue() !== PREFIX + png.toString('base64')) {
    throw new Error('PNG 转换结果与样图不符');
  }
  return output;
}

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: new Date(PINNED.getTime() - 5000) });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } finally {
    await cdp.detach();
  }
  await page.goto(base + ROUTE, { waitUntil: 'load' });
  const output = await convertSample(page, samplePng());
  await shot(page.locator('.tool-card-panel').filter({ has: output }), 'png-preview.jpg', {
    alt: ALT_PREVIEW, caption: CAPTION_PREVIEW, source: ROUTE, purpose: '展示原文件转换结果。',
  });

  const received = await installEndpoint(page, LIMIT);
  const jsonBytes = await measureJsonBody(page);
  const multipart = await submitForm(page);
  if (received.length !== 1) throw new Error(`端点收到 ${received.length} 次请求，预期 1 次`);
  if (multipart.status !== 200) throw new Error(`表单请求应在上限内返回 200，实际 ${multipart.status}`);
  if (jsonBytes <= LIMIT) throw new Error(`JSON 请求体 ${jsonBytes} 字节未超过上限，无法对照`);

  const rows = [
    { name: 'multipart 文件', bytes: multipart.bytes, result: `未超上限，端点返回 ${multipart.status}` },
    { name: '纯 Base64 的 JSON', bytes: jsonBytes, result: `超上限 ${jsonBytes - LIMIT} 字节` },
  ];

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  await page.evaluate(({ rows, limit }) => {
    const panel = document.createElement('section');
    panel.id = 'upload-body-evidence';
    panel.style.cssText = 'width:min(720px,100%);padding:24px;background:#fff;color:#16263b;font:18px system-ui';
    const title = document.createElement('h2');
    title.textContent = '浏览器封装 · 本地演示端点';
    const note = document.createElement('p');
    note.textContent = '端点按实收请求体计数，上限 ' + limit + ' 字节';
    const table = document.createElement('table');
    table.style.cssText = 'width:100%;border-collapse:collapse;text-align:left';
    const head = table.createTHead().insertRow();
    for (const label of ['请求体', '字节数', '结果']) {
      const cell = document.createElement('th');
      cell.textContent = label;
      cell.style.padding = '12px';
      head.append(cell);
    }
    const body = table.createTBody();
    for (const { name, bytes, result } of rows) {
      const row = body.insertRow();
      for (const value of [name, bytes, result]) {
        const cell = row.insertCell();
        cell.textContent = value;
        cell.style.cssText = 'border-top:1px solid #ccd6e2;padding:12px';
      }
    }
    panel.append(title, note, table);
    document.querySelector('.tool-workspace').prepend(panel);
  }, { rows, limit: LIMIT });
  await shot(page.locator('#upload-body-evidence'), 'body-comparison.jpg', {
    alt: ALT_COMPARISON, caption: CAPTION_COMPARISON, source: ROUTE,
    purpose: '对照浏览器实际发出的表单请求与同一张图的 JSON 请求体大小。',
  });
}
