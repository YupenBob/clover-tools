const PINNED = new Date('2026-12-05T10:00:00Z');
const FORMATTER = '/tools/dev/json-formatter/';
const DIFF = '/tools/dev/diff/';
const RAW = '{\n  "theme": "light",\n  "theme": "dark"\n}';
const EXPECTED = '{\n  "theme": "dark"\n}';

const ALT_VALIDATION = '输入 JSON 框中有两个 theme 成员，值分别是 light 和 dark，状态栏显示校验消息。';
const CAPTION_VALIDATION = '输入 JSON 中依次写着 light 和 dark，状态栏显示「JSON 合法，数据完整」。';
const ALT_DIFF = '差异结果框显示花括号和两个 theme 文本行，light 所在行以减号开头。';
const CAPTION_DIFF = '差异结果中，含 light 的一行前有减号，下一行显示含 dark 的字段。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (zone !== 'UTC') throw error;
  }

  async function open(path) {
    await page.goto(new URL(path, base).href, { waitUntil: 'load' });
    await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });
  }

  await open(FORMATTER);
  await page.locator('#jsonInput').fill(RAW);
  await page.locator('#validateBtn').click();
  await page.getByText('JSON 合法，数据完整', { exact: true }).waitFor();
  await shot(page.locator('.tool-workspace'), 'duplicate-validation.jpg', {
    alt: ALT_VALIDATION,
    caption: CAPTION_VALIDATION,
    source: FORMATTER,
    purpose: '记录校验成功时输入框保留的同名成员',
  });

  await page.locator('#indentSelect').selectOption('2');
  await page.locator('#formatBtn').click();
  await page.waitForFunction((value) => document.querySelector('#jsonOutput')?.value === value, EXPECTED);
  const formatted = await page.locator('#jsonOutput').inputValue();

  await open(DIFF);
  await page.locator('#diffA').fill(RAW);
  await page.locator('#diffB').fill(formatted);
  await page.locator('#diffBtn').click();
  await page.getByText('对比完成', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('#diffOut')?.value.includes('-   "theme": "light",'));
  await shot(page.locator('.tool-workspace'), 'duplicate-diff.jpg', {
    alt: ALT_DIFF,
    caption: CAPTION_DIFF,
    source: DIFF,
    purpose: '展示原文与格式化结果之间消失的成员行',
  });
}
