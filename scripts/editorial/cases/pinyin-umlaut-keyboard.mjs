const PINNED = new Date('2026-12-13T10:00:00Z');
const PINYIN = '/tools/dev/pinyin/';
const UNICODE = '/tools/dev/unicode-converter/';
const ALT_TONE = '输入框显示「女绿居区需鱼」，选中「全拼（带声调）」和「空格」，结果框显示「nǚ lǜ jū qū xū yú」。';
const CAPTION_TONE = ALT_TONE;
const ALT_UNICODE = '输入框显示「üvǚ」，结果框列出「字符、码点、十进制、转义」以及各字符对应的行。';
const CAPTION_UNICODE = ALT_UNICODE;

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    const timezone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (timezone !== 'UTC') throw error;
  }

  async function open(route) {
    await page.goto(new URL(route, base).href, { waitUntil: 'load' });
    await page.addStyleTag({
      content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}',
    });
  }

  await open(PINYIN);
  await page.locator('#pyInput').fill('女绿居区需鱼');
  await page.locator('#pyMode').selectOption('tone');
  await page.locator('#pySep').selectOption(' ');
  await page.locator('#pyBtn').click();
  await page.waitForFunction(() =>
    document.querySelector('#pyOutput')?.value === 'nǚ lǜ jū qū xū yú' &&
    document.querySelector('#pyStatus')?.textContent === '转换完成',
  );
  await shot(page.locator('.tool-workspace'), 'pinyin-tone.jpg', {
    alt: ALT_TONE, caption: CAPTION_TONE, source: PINYIN, purpose: '显示六个汉字的带调全拼',
  });

  await open(UNICODE);
  await page.locator('#uc2Input').fill('üvǚ');
  await page.locator('#uc2Char').click();
  await page.waitForFunction(() => {
    const result = document.querySelector('#uc2Output')?.value ?? '';
    return result.includes('ü\tU+00FC') && result.includes('v\tU+0076') &&
      result.includes('ǚ\tU+01DA') && document.querySelector('#uc2Status')?.textContent === '分析完成';
  });
  await shot(page.locator('.tool-workspace'), 'unicode-pinyin.jpg', {
    alt: ALT_UNICODE, caption: CAPTION_UNICODE, source: UNICODE, purpose: '显示 ü、v、ǚ 对应的码点',
  });
}
