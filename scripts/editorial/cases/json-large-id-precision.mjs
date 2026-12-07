const PINNED = new Date('2026-12-07T04:00:00Z');
const FORMATTER = '/tools/dev/json-formatter/';
const DIFF = '/tools/dev/diff/';
const ALT_FORMATTER = '输入内容和输出结果均显示数字字段和带引号的字符串字段。';
const CAPTION_FORMATTER = '输入与输出各有数字字段和带引号的字符串字段。';
const ALT_DIFF = '差异结果里有带加号和减号的两行订单 JSON。';
const CAPTION_DIFF = '差异结果显示带加号和减号的两行订单 JSON。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    if (await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'UTC') throw error;
  }
  await cdp.detach();

  await page.goto(new URL(FORMATTER, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar, header.site-header { display: none !important; }' });
  await page.selectOption('#indentSelect', '2');
  await page.fill('#jsonInput', '{\n  "orderId": 9007199254740993,\n  "orderIdText": "9007199254740993"\n}');
  await page.click('#formatBtn');
  await page.waitForFunction(() =>
    document.querySelector('#statusMsg')?.textContent === '格式化完成' &&
    document.querySelector('#jsonOutput')?.value === '{\n  "orderId": 9007199254740992,\n  "orderIdText": "9007199254740993"\n}');
  await shot(page.locator('.tool-workspace'), 'formatter-id.jpg', {
    alt: ALT_FORMATTER,
    caption: CAPTION_FORMATTER,
    purpose: '对照数字字段与字符串字段的格式化输出',
    source: FORMATTER,
  });

  await page.goto(new URL(DIFF, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar, header.site-header { display: none !important; }' });
  const raw = '{"orderId":9007199254740993}';
  const roundtrip = await page.evaluate((text) => JSON.stringify(JSON.parse(text)), raw);
  await page.fill('#diffA', raw);
  await page.fill('#diffB', roundtrip);
  await page.click('#diffBtn');
  await page.waitForFunction(({ raw, roundtrip }) =>
    document.querySelector('#diffStatus')?.textContent === '对比完成' &&
    document.querySelector('#diffOut')?.value === '+ ' + roundtrip + '\n- ' + raw, { raw, roundtrip });
  await shot(page.locator('section').filter({ has: page.locator('#diffOut') }), 'roundtrip-diff.jpg', {
    alt: ALT_DIFF,
    caption: CAPTION_DIFF,
    purpose: '显示原始响应与浏览器回写文本的差异',
    source: DIFF,
  });
}
