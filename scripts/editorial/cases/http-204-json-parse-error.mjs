export const SOURCE = '/tools/dev/http-tester/';
export const FIXTURES = [
  { path: '/no-content', status: 204, reason: 'No Content', text: '' },
  { path: '/empty-json', status: 200, reason: 'OK', text: '' },
  { path: '/null-json', status: 200, reason: 'OK', text: 'null' },
];

const ALT_EMPTY = '响应结果显示状态 200 和大小 0 字符，响应体分隔行下方为空。';
const CAPTION_EMPTY = ALT_EMPTY;
const ALT_NULL = '响应结果显示状态 200 和大小 4 字符，响应体分隔行下方是 null。';
const CAPTION_NULL = ALT_NULL;

export async function sendFixture(page, origin, fixture) {
  await page.locator('#httpUrl').fill(origin + fixture.path);
  const responsePromise = page.waitForResponse(response => response.url() === origin + fixture.path);
  await page.getByRole('button', { name: '发送请求', exact: true }).click();
  const response = await responsePromise;
  const meta = page.locator('#httpMeta');
  await meta.filter({ hasText: new RegExp('^状态 ' + fixture.status + ' ' + fixture.reason + ' · 耗时 \\d+ms · 大小 ' + fixture.text.length + ' 字符$') }).waitFor();
  return response;
}

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(new Date('2026-12-09T06:00:00Z'));
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
    await page.goto(new URL(SOURCE, base).href, { waitUntil: 'load' });
    const output = page.locator('#httpOutput');
    const panel = page.locator('.tool-card-panel').filter({ has: output });
    const origin = new URL('/__editorial/http-204', base).href;
    for (const [fixture, name, alt, caption] of [
      [FIXTURES[1], 'empty-response', ALT_EMPTY, CAPTION_EMPTY],
      [FIXTURES[2], 'null-response', ALT_NULL, CAPTION_NULL],
    ]) {
      await page.route(origin + fixture.path, route => route.fulfill({
        status: fixture.status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: fixture.text,
      }), { times: 1 });
      await sendFixture(page, origin, fixture);
      await output.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await shot(panel, name + '.jpg', { alt, caption, source: SOURCE, purpose: '对照响应状态及正文' });
    }
  } finally {
    await cdp.detach();
  }
}
