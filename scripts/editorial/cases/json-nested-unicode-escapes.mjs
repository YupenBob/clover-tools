const PINNED = new Date('2026-12-05T06:00:00Z');
const ROUTE = '/tools/dev/json-formatter/';
const ALT_CONTRAST = '输出结果里 plain 的 name 为汉字「中」，literal 的 name 带反斜杠。';
const CAPTION_CONTRAST = '输出结果里 plain 的 name 显示「中」，literal 的 name 显示带反斜杠的转义文本。';
const ALT_NESTED = '输出结果里 name 的字符串值带引号，里面有花括号和带反斜杠的引号。';
const CAPTION_NESTED = '输出结果里 name 的值带外层引号，花括号内可见转义引号。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    const timezone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (timezone !== 'UTC') throw error;
  }

  await page.goto(`${base}${ROUTE}`, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar, header.site-header { display: none !important; }' });
  await page.selectOption('#indentSelect', '2');
  const workspace = page.locator('.tool-workspace');
  const scenes = [
    {
      input: String.raw`{
  "plain": {"name": "\u4e2d"},
  "literal": {"name": "\\u4e2d"}
}`,
      output: String.raw`{
  "plain": {
    "name": "中"
  },
  "literal": {
    "name": "\\u4e2d"
  }
}`,
      file: 'escape-contrast.jpg',
      alt: ALT_CONTRAST,
      caption: CAPTION_CONTRAST,
      purpose: '对照普通转义和字面反斜杠的格式化结果',
    },
    {
      input: String.raw`{"name":"{\"name\":\"\\u4e2d\"}"}`,
      output: String.raw`{
  "name": "{\"name\":\"\\u4e2d\"}"
}`,
      file: 'nested-string.jpg',
      alt: ALT_NESTED,
      caption: CAPTION_NESTED,
      purpose: '展示内嵌 JSON 文本仍以字符串形式出现在输出中',
    },
  ];

  for (const { input, output, file, alt, caption, purpose } of scenes) {
    await page.fill('#jsonInput', input);
    await page.click('#formatBtn');
    await page.waitForFunction(
      (expected) => document.querySelector('#statusMsg')?.textContent === '格式化完成' &&
        document.querySelector('#jsonOutput')?.value === expected,
      output,
    );
    await shot(workspace, file, { alt, caption, purpose, source: ROUTE });
  }
}
