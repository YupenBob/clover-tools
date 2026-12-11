const CAPTION_JSON = 'JSON 输入框显示含反斜杠转义的样例，下方状态栏显示「JSON 合法，数据完整」';
const CAPTION_XML = 'XML 输入框显示包含数字字符引用的 v 元素，下方状态栏以「XML 不合法」开头';
const ALT_JSON = CAPTION_JSON;
const ALT_XML = CAPTION_XML;

export default async function ({ page, base, shot }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));

  const jsonRoute = '/tools/dev/json-formatter/';
  await page.goto(base + jsonRoute);
  await page.locator('#jsonInput').fill(String.raw`{"nul":"A\u0000B","feed":"A\fB","tab":"A\tB"}`);
  await page.locator('#validateBtn').click();
  await page.locator('#statusMsg').filter({ hasText: 'JSON 合法，数据完整' }).waitFor();
  await shot(page.locator('section').filter({ has: page.locator('#jsonInput') }).last(), 'json-valid.jpg', {
    alt: ALT_JSON, caption: CAPTION_JSON, source: jsonRoute, purpose: '记录 JSON 校验通过的状态',
  });

  const xmlRoute = '/tools/dev/xml-formatter/';
  await page.goto(base + xmlRoute);
  await page.locator('#xmlInput').fill('<v>A&#x0;B</v>');
  await page.locator('#xmlCheck').click();
  await page.locator('#xmlStatus').filter({ hasText: 'XML 不合法：' }).waitFor();
  await shot(page.locator('section').filter({ has: page.locator('#xmlInput') }).last(), 'xml-invalid.jpg', {
    alt: ALT_XML, caption: CAPTION_XML, source: xmlRoute, purpose: '记录 XML 字符引用校验失败的状态',
  });
}
