const PINNED_TIME = new Date('2026-12-11T10:00:00Z');
const TEXT_ROUTE = '/tools/dev/text-transform/';
const UNICODE_ROUTE = '/tools/dev/unicode-converter/';

const ALT_UPPER = '「输入文本」框显示 istanbul，「转换结果」框显示 ISTANBUL。';
const CAPTION_UPPER = ALT_UPPER;
const ALT_POINTS = '「输入内容」框显示 Iİiı，「结果」框逐行列出字符和码点。';
const CAPTION_POINTS = ALT_POINTS;

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: new Date(PINNED_TIME.getTime() - 60_000) });
  await page.clock.pauseAt(PINNED_TIME);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } finally {
    await cdp.detach();
  }

  async function open(route) {
    await page.goto(new URL(route, base).href, { waitUntil: 'load' });
    await page.addStyleTag({
      content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}',
    });
  }

  await open(TEXT_ROUTE);
  await page.locator('#ttInput').fill('istanbul');
  await page.locator('#ttMode').selectOption('upper');
  await page.locator('#ttBtn').click();
  await page.waitForFunction(() => document.querySelector('#ttOutput')?.value === 'ISTANBUL',
    null, { polling: 100 });
  await shot(page.locator('.tool-workspace'), 'default-uppercase.jpg', {
    alt: ALT_UPPER, caption: CAPTION_UPPER, source: TEXT_ROUTE, purpose: CAPTION_UPPER,
  });

  await open(UNICODE_ROUTE);
  await page.locator('#uc2Input').fill('Iİiı');
  await page.locator('#uc2Char').click();
  await page.waitForFunction(() => {
    const lines = document.querySelector('#uc2Output')?.value.split('\n') ?? [];
    return lines.length === 5 && lines[1].startsWith('I\tU+0049\t') &&
      lines[2].startsWith('İ\tU+0130\t') && lines[3].startsWith('i\tU+0069\t') &&
      lines[4].startsWith('ı\tU+0131\t');
  }, null, { polling: 100 });
  await shot(page.locator('.tool-workspace'), 'inspect-code-points.jpg', {
    alt: ALT_POINTS, caption: CAPTION_POINTS, source: UNICODE_ROUTE, purpose: CAPTION_POINTS,
  });
}
