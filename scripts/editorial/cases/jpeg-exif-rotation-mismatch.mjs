const ROUTE = '/tools/daily/image-convert/';
const PINNED = new Date('2026-12-14T12:00:00Z');
const CAPTION_SOURCE = '横幅图片里的蓝色箭头指向左边，左上角有黄色方块。';
const ALT_SOURCE = CAPTION_SOURCE;
const CAPTION_EXPORT = '竖幅图片里的蓝色箭头指向上方，右上角有黄色方块。';
const ALT_EXPORT = CAPTION_EXPORT;

// 自绘箭头 JPEG。两张样图共用这段数据，只改 EXIF IFD0 的 Orientation。
const ARROW_JPEG = [
  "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",
  "AAAAAAAAAAAD/9k=",
].join('');

export function makeArrowJpeg(orientation) {
  const jpeg = Buffer.from(ARROW_JPEG, 'base64');
  // APP1, Exif signature, big-endian TIFF, one SHORT entry, next IFD offset zero.
  const exif = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010001000000000000', 'hex');
  exif.writeUInt16BE(orientation, 28);
  return { name: `arrow-orientation-${orientation}.jpg`, mimeType: 'image/jpeg',
    buffer: Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]),
  };
}

export async function selectArrow(page, orientation) {
  if (!await page.locator('#icPick').isVisible()) await page.locator('#icExit').click();
  await page.locator('#icFile').setInputFiles(makeArrowJpeg(orientation));
  await page.locator('#imageConvert[data-process="ready"]').waitFor();
}

export async function convertArrow(page, format = 'png') {
  await page.locator('#icFormat').selectOption(format);
  await page.locator('#icConvert').click();
  await page.locator('#imageConvert[data-process="success"]').waitFor();
  await page.locator('#icDownload').waitFor({ state: 'visible' });
}

export async function openImagePreview(page, selector) {
  const [preview] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator(selector).click(),
  ]);
  const image = preview.locator('img');
  await image.evaluate(element => element.decode());
  return { preview, image };
}

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    if (await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'UTC') throw error;
  } finally {
    await cdp.detach();
  }

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  await selectArrow(page, 1);
  const source = await openImagePreview(page, '#icSourcePreview');
  try {
    await shot(source.image, 'orientation-source.jpg', {
      alt: ALT_SOURCE, caption: CAPTION_SOURCE, source: ROUTE,
      purpose: '记录方向为 1 的原图预览。',
    });
  } finally {
    await source.preview.close();
  }

  await selectArrow(page, 6);
  await convertArrow(page);
  const result = await openImagePreview(page, '#icResultPreview');
  try {
    await shot(result.image, 'orientation-export.jpg', {
      alt: ALT_EXPORT, caption: CAPTION_EXPORT, source: ROUTE,
      purpose: '记录方向为 6 的 JPG 转成 PNG 后的结果预览。',
    });
  } finally {
    await result.preview.close();
  }
}
