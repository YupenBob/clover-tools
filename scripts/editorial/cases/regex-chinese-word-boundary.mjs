// 同一混合文本下比较中文单词边界与固定中文关键词的匹配结果。
const PINNED = new Date('2026-12-19T04:00:00Z');
const SAMPLE = '中文 中文版 A中文B cat cat_ 猫cat猫';
const ALT_BOUNDARY = '正则表达式输入框显示 \\b中文\\b，测试文本为中文 中文版 A中文B cat cat_ 猫cat猫；g 全局勾选，状态为找到 1 处匹配，匹配高亮面板中 A中文B 的中文带高亮底色。';
const CAPTION_BOUNDARY = '表达式为 \\b中文\\b，状态显示找到 1 处匹配，A中文B 中的中文带高亮底色。';
const ALT_LITERAL = '正则表达式输入框显示中文，测试文本与前图相同；g 全局勾选，状态为找到 3 处匹配，匹配高亮面板中文本开头、中文版开头与 A中文B 中间各有一处中文高亮。';
const CAPTION_LITERAL = '表达式为中文，状态显示找到 3 处匹配，匹配高亮面板中出现三处中文高亮。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    const current = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (current !== 'UTC') throw error;
  }
  await page.goto(base + '/tools/dev/regex-tester/', { waitUntil: 'load' });
  await page.addStyleTag({
    content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}',
  });
  await page.locator('#reSample').click();
  await page.waitForFunction(() => document.querySelector('#rePattern').value.includes('@'));
  await page.locator('#flagG').check();
  for (const id of ['flagI', 'flagM', 'flagS', 'flagU']) {
    await page.locator('#' + id).uncheck();
  }
  await page.locator('#reText').fill(SAMPLE);
  await page.locator('#rePattern').fill('\\b中文\\b');
  await page.waitForFunction(() => {
    return document.querySelector('#reStatus').textContent === '找到 1 处匹配'
      && document.querySelectorAll('#reView mark').length === 1
      && document.querySelector('#reOutput').value.includes('位置 8');
  });
  const workspace = page.locator('.tool-workspace');
  await shot(workspace, 'word-boundary.jpg', {
    alt: ALT_BOUNDARY, caption: CAPTION_BOUNDARY, source: '/tools/dev/regex-tester/',
    purpose: '展示中文边界断言在中英文混合样本中的命中位置',
  });
  await page.locator('#rePattern').fill('中文');
  await page.waitForFunction(() => {
    return document.querySelector('#reStatus').textContent === '找到 3 处匹配'
      && document.querySelectorAll('#reView mark').length === 3
      && document.querySelector('#reOutput').value.includes('位置 0');
  });
  await shot(workspace, 'literal-match.jpg', {
    alt: ALT_LITERAL, caption: CAPTION_LITERAL, source: '/tools/dev/regex-tester/',
    purpose: '展示固定中文关键词在相同文本中的全部命中',
  });
}
