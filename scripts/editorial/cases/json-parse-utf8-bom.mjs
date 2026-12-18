const PINNED = new Date('2026-12-18T22:00:00Z');
const GOOD = '{"ok":true}';
const BAD = '\uFEFF' + GOOD;

const ALT_ESCAPE = 'Unicode 转换器工作区，结果框开头为 \\uFEFF\\u007B，状态栏显示「编码完成」。';
const CAPTION_ESCAPE = 'Unicode 转换器的结果框以 \\uFEFF\\u007B 开头，状态文字为「编码完成」。';
const ALT_FORMAT = 'JSON 格式化工具工作区，输入框显示紧凑的 ok 对象，状态栏显示「格式化完成」，输出结果框内为分行缩进的 ok 对象。';
const CAPTION_FORMAT = 'JSON 格式化工具显示「格式化完成」，输出结果框中为分行缩进的 ok 对象。';

async function openTool(page, base, slug) {
  await page.goto(base + '/tools/dev/' + slug + '/', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({
    content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}',
  });
}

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

  await openTool(page, base, 'unicode-converter');
  await page.fill('#uc2Input', BAD);
  await page.click('#uc2Enc');
  await page.waitForFunction(() =>
    document.querySelector('#uc2Output')?.value.startsWith('\\uFEFF\\u007B') &&
    document.querySelector('#uc2Status')?.textContent === '编码完成',
  );
  await shot(page.locator('.tool-workspace'), 'bom-escape.jpg', {
    alt: ALT_ESCAPE,
    caption: CAPTION_ESCAPE,
    source: '/tools/dev/unicode-converter/',
    purpose: '展示文本首字符经过 Unicode 转义后的可见形式',
  });

  await openTool(page, base, 'json-formatter');
  await page.selectOption('#indentSelect', '4');
  for (const text of [GOOD, BAD]) {
    await page.fill('#jsonInput', text);
    await page.click('#validateBtn');
    await page.waitForFunction(() =>
      document.querySelector('#statusMsg')?.textContent === 'JSON 合法，数据完整',
    );
    await page.click('#formatBtn');
    await page.waitForFunction(() =>
      document.querySelector('#statusMsg')?.textContent === '格式化完成' &&
      document.querySelector('#jsonOutput')?.value === '{\n    "ok": true\n}',
    );
  }
  await page.waitForFunction(() =>
    document.querySelector('#jsonInput')?.value.codePointAt(0) === 0xfeff,
  );
  await shot(page.locator('.tool-workspace'), 'bom-format.jpg', {
    alt: ALT_FORMAT,
    caption: CAPTION_FORMAT,
    source: '/tools/dev/json-formatter/',
    purpose: '展示带初始标记的测试文本经工具处理后得到格式化结果',
  });
}
