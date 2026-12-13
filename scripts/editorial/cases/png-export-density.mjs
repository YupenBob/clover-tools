import { crc32, deflateSync } from 'node:zlib';

const ROUTE = '/tools/daily/image-convert/';
const PINNED = new Date('2026-12-13T12:00:00Z');
const CAPTION_RESULT = '原图与结果栏都显示 PNG 和像素尺寸，右侧有下载图片链接。';
const CAPTION_CHUNKS = '原图和结果栏下方列出两份 PNG 的 IHDR 与 pHYs 读数。';
const ALT_RESULT = CAPTION_RESULT;
const ALT_CHUNKS = CAPTION_CHUNKS;
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

export const SAMPLE_WIDTH = 1200;
export const SAMPLE_HEIGHT = 600;
export const SAMPLE_DENSITY = 300;
export const METRES_PER_INCH = 0.0254;

function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name, 'ascii'), data]);
  const packed = Buffer.alloc(body.length + 8);
  packed.writeUInt32BE(data.length);
  body.copy(packed, 4);
  packed.writeUInt32BE(crc32(body), packed.length - 4);
  return packed;
}

export function makeSample(physical = {
  x: Math.round(SAMPLE_DENSITY / METRES_PER_INCH),
  y: Math.round(SAMPLE_DENSITY / METRES_PER_INCH),
  unit: 1,
}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SAMPLE_WIDTH, 0);
  header.writeUInt32BE(SAMPLE_HEIGHT, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = 1 + SAMPLE_WIDTH * 3;
  const raster = Buffer.alloc(stride * SAMPLE_HEIGHT, 0);
  const colors = [[26, 52, 87], [17, 115, 108], [236, 176, 65]];
  const background = [237, 243, 249];
  for (let y = 0; y < SAMPLE_HEIGHT; y++) {
    for (let x = 0; x < SAMPLE_WIDTH; x++) {
      const offset = y * stride + 1 + x * 3;
      const inner = x >= 60 && x < 1140 && y >= 60 && y < 540;
      const rgb = inner ? colors[Math.floor((x - 60) / 360)] : background;
      raster.set(rgb, offset);
    }
  }
  const pieces = [PNG_SIGNATURE, chunk('IHDR', header)];
  if (physical) {
    const data = Buffer.alloc(9);
    data.writeUInt32BE(physical.x, 0);
    data.writeUInt32BE(physical.y, 4);
    data.writeUInt8(physical.unit, 8);
    pieces.push(chunk('pHYs', data));
  }
  pieces.push(chunk('IDAT', deflateSync(raster)), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(pieces);
}

export function inspectPng(bytes) {
  const png = Buffer.from(bytes);
  if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new Error('PNG 签名不符');
  const chunks = [];
  let dimensions;
  let physical = null;
  let offset = PNG_SIGNATURE.length;
  while (offset + 12 <= png.length) {
    const size = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const start = offset + 8;
    const next = start + size + 4;
    if (next > png.length) throw new Error('PNG 数据块不完整');
    chunks.push(type);
    if (type === 'IHDR') {
      if (size !== 13 || offset !== PNG_SIGNATURE.length) throw new Error('IHDR 的长度或位置不符');
      dimensions = { width: png.readUInt32BE(start), height: png.readUInt32BE(start + 4) };
    }
    if (type === 'pHYs') {
      if (size !== 9 || physical) throw new Error('pHYs 长度不符或重复出现');
      physical = { x: png.readUInt32BE(start), y: png.readUInt32BE(start + 4), unit: png[start + 8] };
    }
    if (type === 'IEND' && dimensions && next === png.length) return { dimensions, physical, chunks };
    offset = next;
  }
  throw new Error('未读到完整的 IHDR 与 IEND');
}

export async function runConversion(page, base, readBlob) {
  const ic = name => page.locator('#ic' + name);
  const workspace = page.locator('#imageConvert');
  const reveal = async () => {
    if (!(await ic('Pick').isVisible())) await ic('Exit').click();
  };

  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } finally {
    await cdp.detach();
  }
  await page.goto(base + ROUTE, { waitUntil: 'load' });
  await page.waitForFunction(() => !document.querySelector('#icFormat').disabled);
  await reveal();

  const original = makeSample();
  await ic('File').setInputFiles({ name: 'print-density.png', mimeType: 'image/png', buffer: original });
  await page.waitForFunction(() => document.querySelector('#imageConvert').dataset.process === 'ready');
  await reveal();
  await ic('Format').selectOption('png');
  await ic('SettingsToggle').click();
  const settings = {
    maxWidth: await ic('MaxWidth').inputValue(),
    maxHeight: await ic('MaxHeight').inputValue(),
    estimate: await ic('Estimate').innerText(),
    qualityHidden: await ic('QualityField').isHidden(),
  };
  await ic('SettingsClose').click();
  await reveal();
  await ic('Convert').click();
  await page.waitForFunction(() => document.querySelector('#imageConvert').dataset.process === 'success');
  await reveal();
  await ic('Download').waitFor({ state: 'visible' });
  const result = await readBlob(await ic('Download').getAttribute('href'));
  return {
    workspace,
    settings,
    bytes: Buffer.from(result.bytes),
    original: inspectPng(original),
    result: inspectPng(result.bytes),
    labels: {
      original: await ic('Source').innerText(),
      result: await ic('Result').innerText(),
      download: await ic('Download').innerText(),
    },
  };
}

export default async function ({ page, base, shot, readBlob }) {
  const conversion = await runConversion(page, base, readBlob);
  const { workspace, original, result } = conversion;
  await shot(workspace.locator('.ic-grid'), 'png-result.jpg', {
    alt: ALT_RESULT, caption: CAPTION_RESULT, source: ROUTE,
    purpose: '显示转换页的像素尺寸和下载入口。',
  });

  await page.evaluate(async ({ original, result }) => {
    const check = document.createElement('section');
    check.id = 'png-density-check';
    check.style.cssText = 'margin-top:14px;padding:16px;border-radius:12px;background:#eef4fa;color:#173254;font:18px/1.6 system-ui,sans-serif';
    const title = document.createElement('h3');
    title.textContent = 'PNG 数据块检查';
    title.style.cssText = 'margin:0 0 6px;color:inherit;font-size:22px';
    check.append(title);
    for (const [label, { dimensions, physical }] of [['原图文件', original], ['导出文件', result]]) {
      const row = document.createElement('p');
      row.style.margin = '0';
      const density = physical
        ? `pHYs ${physical.x} × ${physical.y}，单位标记 ${physical.unit}`
        : 'pHYs 未找到';
      row.textContent = `${label} · IHDR ${dimensions.width} × ${dimensions.height} px · ${density}`;
      check.append(row);
      console.info(row.textContent);
    }
    const grid = document.querySelector('#imageConvert .ic-grid');
    const region = document.createElement('div');
    region.id = 'png-density-comparison';
    grid.before(region);
    region.append(grid, check);
    await document.fonts.ready;
  }, { original, result });
  await shot(workspace.locator('#png-density-comparison'), 'png-chunks.jpg', {
    alt: ALT_CHUNKS, caption: CAPTION_CHUNKS, source: ROUTE,
    purpose: '在原图与结果栏下对照两份文件的块读数。',
  });
  return conversion;
}
