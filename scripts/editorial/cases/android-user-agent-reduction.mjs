const INFO_ROUTE = '/tools/fun/browser-info/';
const PARSER_ROUTE = '/tools/dev/ua-parser/';
const REDUCED_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const ALT_INFO = '浏览器与设备信息面板的 User-Agent 行，括号内有 Android 10 和 K。';
const CAPTION_INFO = '「浏览器与设备信息」表的「User-Agent」一行包含 Android 10 和 K。';
const ALT_PARSER = '解析结果面板中，操作系统一行的右侧是 Android 10。';
const CAPTION_PARSER = '「解析结果」表的「操作系统」一行显示 Android 10。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1000, height: 1200 });
  await page.clock.setFixedTime(new Date('2026-12-07T06:00:00Z'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.addInitScript((ua) => {
    Object.defineProperty(navigator, 'userAgent', { value: ua });
    Object.defineProperty(navigator, 'userAgentData', { value: undefined });
  }, REDUCED_UA);

  await page.goto(new URL(INFO_ROUTE, base).href, { waitUntil: 'domcontentloaded' });
  const info = page.locator('.tool-card-panel').filter({ has: page.locator('#biTable') });
  await info.getByRole('cell', { name: REDUCED_UA, exact: true }).waitFor();
  await shot(info, 'reduced-agent.jpg', {
    alt: ALT_INFO, caption: CAPTION_INFO, source: INFO_ROUTE, purpose: '文档样本在查询表中的回显',
  });

  await page.goto(new URL(PARSER_ROUTE, base).href, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '使用本机 UA', exact: true }).click();
  const parsed = page.locator('.tool-card-panel').filter({ has: page.locator('#uaTable') });
  await parsed.getByRole('cell', { name: 'Android 10', exact: true }).waitFor();
  await shot(parsed, 'parsed-agent.jpg', {
    alt: ALT_PARSER, caption: CAPTION_PARSER, source: PARSER_ROUTE, purpose: '文档样本在解析表中的显示',
  });
}
