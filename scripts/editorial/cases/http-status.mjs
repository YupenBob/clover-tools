const ROUTE = '/tools/dev/http-status/';
const PINNED = new Date('2026-12-01T06:00:00Z');

const ALT_500 = '状态码详情：首行为「服务器内部错误 · 5xx 服务器错误」，下方依次为含义、常见场景、常见原因、排查建议、缓存、重试、请求方法与头字段。';
const CAPTION_500 = ALT_500;
const ALT_504 = '状态码详情：首行为「网关超时 · 5xx 服务器错误」，下方依次为含义、常见场景、常见原因、排查建议、缓存、重试、请求方法与头字段。';
const CAPTION_504 = ALT_504;

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    if (await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'UTC') throw error;
  } finally {
    await cdp.detach();
  }

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const state = document.querySelector('#hsReference')?.getAttribute('data-presentation-state');
    return state === 'primary' || state === 'reveal';
  });
  if (!(await page.locator('#hsSearch').isVisible())) {
    await page.locator('#hsExit').focus();
    await page.keyboard.press('Enter');
  }

  const detail = page.locator('#hsDetail');
  for (const { code, title, alt, caption } of [
    { code: '500', title: '500 Internal Server Error', alt: ALT_500, caption: CAPTION_500 },
    { code: '504', title: '504 Gateway Timeout', alt: ALT_504, caption: CAPTION_504 },
  ]) {
    await page.locator('#hsSearch').fill(code);
    await page.locator('#hsConfirm').click();
    await detail.getByRole('heading', { name: title, exact: true }).waitFor();
    await page.waitForFunction(expected => location.hash === '#' + expected, code);
    await shot(detail, `status-${code}.jpg`, { alt, caption, source: ROUTE, purpose: '展示状态码详情' });
  }
}
