const ROUTE = '/tools/daily/image-convert/';
const PINNED = new Date('2026-12-05T12:00:00Z');
const CAPTION_RESULT = '原图栏显示 JPG，结果栏显示 PNG，两栏有尺寸和体积，右侧有下载图片链接。';
const CAPTION_DETAIL = '原始 PNG、低质量 JPG 和转回的 PNG 并排显示小字、彩色细线和白底。';
const ALT_RESULT = CAPTION_RESULT;
const ALT_DETAIL = CAPTION_DETAIL;

export function drawSample() {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 320, 160);
  ctx.fillStyle = '#132747';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText('PRINT PROOF', 26, 42);
  ctx.font = '11px monospace';
  ctx.fillText('Room 08 | Gate B | 06:45', 26, 73);
  ctx.fillStyle = '#ca2551';
  ctx.fillRect(26, 77, 162, 1);
  ctx.fillStyle = '#057867';
  ctx.fillText('READ THE SMALL PRINT', 26, 100);
  ctx.fillRect(26, 106, 126, 1);
  return canvas.toDataURL('image/png');
}

export async function runConversion(page, base, readBlob) {
  if (typeof readBlob !== 'function') throw new Error('runConversion 需要传入 readBlob（由 capture-child 提供，只读 blob:/data:）');
  const ic = name => page.locator('#ic' + name);
  const workspace = page.locator('#imageConvert');
  const reveal = async () => {
    if (!await ic('Pick').isVisible()) await ic('Exit').click();
  };
  const select = async (image, name) => {
    await reveal();
    await ic('File').setInputFiles({ name, mimeType: image.type, buffer: Buffer.from(image.bytes) });
    await page.waitForFunction(() => document.querySelector('#imageConvert').dataset.process === 'ready');
  };
  const convert = async () => {
    await reveal();
    await ic('Convert').click();
    await page.waitForFunction(() => document.querySelector('#imageConvert').dataset.process === 'success');
    return readBlob(await ic('ResultPreview').getAttribute('href'));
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
  const original = await readBlob(await page.evaluate(drawSample));
  await select(original, 'small-print.png');
  await ic('Format').selectOption('jpg');
  await ic('SettingsToggle').click();
  await ic('Quality').fill('12');
  const quality = await ic('Quality').inputValue();
  await ic('SettingsClose').click();
  const jpg = await convert();
  await select(jpg, 'small-print-lossy.jpg');
  await ic('Format').selectOption('png');
  await ic('SettingsToggle').click();
  const pngSettings = {
    qualityHidden: await ic('QualityField').isHidden(),
    maxWidth: await ic('MaxWidth').inputValue(),
    maxHeight: await ic('MaxHeight').inputValue(),
    estimate: await ic('Estimate').innerText(),
  };
  await ic('SettingsClose').click();
  const png = await convert();
  await reveal();
  await ic('Download').waitFor({ state: 'visible' });
  return {
    workspace, original, jpg, png, quality, pngSettings,
    result: {
      source: await ic('Source').innerText(),
      sourceSize: await ic('SourceSize').innerText(),
      target: await ic('Result').innerText(),
      targetSize: await ic('ResultSize').innerText(),
      difference: await ic('Difference').innerText(),
      download: await ic('Download').innerText(),
      filename: await ic('Download').getAttribute('download'),
    },
  };
}

export default async function ({ page, base, shot, readBlob }) {
  const { workspace, original, jpg, png } = await runConversion(page, base, readBlob);
  await shot(workspace.locator('.ic-grid'), 'png-result.jpg', {
    alt: ALT_RESULT, caption: CAPTION_RESULT, source: ROUTE,
    purpose: '核对原图和结果的格式、尺寸及体积。',
  });

  await page.evaluate(images => {
    const panel = document.createElement('section');
    panel.id = 'pixel-comparison';
    panel.style.cssText = 'display:grid;grid-template-columns:repeat(3, 1fr);gap:16px;padding:20px;background:#edf2f8;color:#132747;font:18px sans-serif;width:max-content';
    const labels = ['原始 PNG', '低质量 JPG', '转回的 PNG'];
    return Promise.all(images.map(async ({ bytes, type }, index) => {
      const column = document.createElement('div');
      const heading = document.createElement('div');
      heading.textContent = labels[index];
      heading.style.marginBottom = '10px';
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 104;
      column.append(heading, canvas);
      panel.append(column);
      if (index === 0) document.body.append(panel);
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type }));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bitmap, 22, 55, 180, 52, 0, 0, 360, 104);
      bitmap.close();
    }));
  }, [original, jpg, png]);
  await shot(page.locator('#pixel-comparison'), 'pixel-detail.jpg', {
    alt: ALT_DETAIL, caption: CAPTION_DETAIL, source: ROUTE,
    purpose: '用相同倍率对照三份文件的小字区域。',
  });
}
