const PINNED = new Date('2026-11-30T18:00:00Z');
const PRODUCT = '{"name":"Pen","stock":7,"tags":["office"]}';
const ROUTE = '/tools/dev/json-codegen/';
const ALT_RESULT = '代码生成工作区里，语言选择框显示 Java，类型名输入框显示 Product，状态栏显示「生成完成」。';
const CAPTION_RESULT = '「目标语言」显示 Java，「类型名」为 Product，状态栏显示「生成完成」。';
const ALT_ARRAY = 'JSON 输入框内有一行方括号包围的商品数据，下方有红色状态文字「请输入对象类型的 JSON（顶层为 {}）」。';
const CAPTION_ARRAY = '输入框显示商品数组，状态栏显示「请输入对象类型的 JSON（顶层为 {}）」。';

export default async function ({page, base, shot}) {
  await page.setViewportSize({width: 1280, height: 1000});
  await page.clock.install({time: PINNED});
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', {timezoneId: 'UTC'});
  } catch (error) {
    const actual = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (actual !== 'UTC') throw error;
  }

  await page.goto(`${base}${ROUTE}`, {waitUntil: 'load'});
  await page.addStyleTag({content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}'});
  const workspace = page.locator('.tool-workspace');
  const input = page.locator('#jcgInput');
  const generate = page.locator('#jcgBtn');
  const status = page.locator('#jcgStatus');

  await page.selectOption('#jcgLang', 'java');
  await page.fill('#jcgName', 'Product');
  await input.fill(PRODUCT);
  await generate.click();
  await status.filter({hasText: '生成完成'}).waitFor();
  await page.waitForFunction(() => document.querySelector('#jcgOutput')?.value.startsWith('public class Product'));
  await shot(workspace, 'java-result.jpg', {
    alt: ALT_RESULT,
    caption: CAPTION_RESULT,
    source: ROUTE,
    purpose: '展示生成 Java 类时的语言、类型名和成功提示',
  });

  await page.locator('#jcgClear').click();
  await input.fill(`[${PRODUCT}]`);
  await generate.click();
  await status.filter({hasText: '请输入对象类型的 JSON（顶层为 {}）'}).waitFor();
  await shot(workspace, 'java-array.jpg', {
    alt: ALT_ARRAY,
    caption: CAPTION_ARRAY,
    source: ROUTE,
    purpose: '展示顶层数组触发的状态提示',
  });
}
