const ROUTE = '/tools/daily/image-compress/';
const FIXED_TIME = new Date('2026-11-29T12:00:00Z');
const CAPTION_SETTINGS = '设置面板显示目标体积、单位和允许缩小尺寸的勾选框。';
const ALT_SETTINGS = CAPTION_SETTINGS;
const CAPTION_RESULT = '原图和结果并排显示，下方有目标体积状态和下载图片按钮。';
const ALT_RESULT = CAPTION_RESULT;

export default async function ({ page, base, shot }) {
  const el = name => page.locator('#imgComp' + name);
  const waitProcess = process => page.waitForFunction(
    process => document.querySelector('#imageCompress')?.dataset.process === process, process,
  );

  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(FIXED_TIME);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } finally {
    await cdp.detach();
  }

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  if (!await el('Sample').isVisible()) await el('Exit').click();
  await el('Sample').click();
  await waitProcess('ready');
  await el('SettingsToggle').click();
  await el('Mode').selectOption('target');
  await el('Target').fill('2');
  await el('Unit').selectOption('KiB');
  await el('AllowResize').check();
  await shot(el('Settings'), 'target-settings.jpg', {
    alt: ALT_SETTINGS, caption: CAPTION_SETTINGS, source: ROUTE,
    purpose: '展示目标体积的输入项与尺寸选项。',
  });

  await el('SettingsClose').click();
  if (!await el('Compress').isVisible()) await el('Exit').click();
  await el('Compress').click();
  await waitProcess('done');
  await page.waitForFunction(() => ['OriginalPreview', 'ResultPreview'].every(
    name => document.getElementById('imgComp' + name)?.naturalWidth > 0,
  ));
  await el('TargetOutcome').waitFor();
  await el('Download').waitFor();
  await shot(page.locator('#imageCompress'), 'target-result.jpg', {
    alt: ALT_RESULT, caption: CAPTION_RESULT, source: ROUTE,
    purpose: '展示原图、结果预览与体积对照。',
  });
}
