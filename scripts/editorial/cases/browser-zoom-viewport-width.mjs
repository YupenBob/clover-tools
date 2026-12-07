const SOURCE = '/tools/fun/browser-info/';
// 只保留一张真实界面截图：headless 环境无法复现浏览器菜单里的页面缩放档位，
// 仿真出来的"放大组"表内读数与真实 125% 缩放不等价，因此不再出第二张图。
const ALT_BASELINE = '浏览器信息表：窗口视口一行读到 1200 × 900，像素比一行读到 1。';
const CAPTION_BASELINE = '页面缩放 100% 时，表格中的「窗口视口」为 1200 × 900，「像素比」为 1。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.clock.setFixedTime(new Date('2026-12-07T18:00:00Z'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

  const url = new URL(SOURCE, base).href;
  const table = page.locator('#biTable');
  const workspace = page.locator('.tool-workspace').filter({ has: table });
  const cell = (label) => table.getByRole('row', { name: new RegExp('^' + label) }).getByRole('cell');

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await table.getByRole('rowheader', { name: '触摸支持', exact: true }).waitFor();
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });

  await cell('窗口视口').filter({ hasText: /^1200 × 900$/ }).waitFor();
  await cell('像素比').filter({ hasText: /^1$/ }).waitFor();
  await shot(workspace, 'zoom-baseline.jpg', {
    alt: ALT_BASELINE, caption: CAPTION_BASELINE, source: SOURCE, purpose: '100% 页面缩放下的窗口视口与像素比',
  });

  await cdp.detach();
}
