const PINNED = new Date('2026-12-10T18:00:00Z');
const ROUTE = '/tools/dev/json-codegen/';
const ALT_MAP = '输出代码框显示 public class Wrapper 和 private Map<String, Object> data;。';
const CAPTION_MAP = '代码框显示 Wrapper 类和 Map 类型的 data 字段。';
const ALT_LIST = '输出代码框显示 public class Wrapper 和 private List<Map<String, Object>> data;。';
const CAPTION_LIST = '代码框显示 Wrapper 类和 List 类型的 data 字段。';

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

  await page.goto(new URL(ROUTE, base).href, { waitUntil: 'load' });
  await page.selectOption('#jcgLang', 'java');
  await page.fill('#jcgName', 'Wrapper');
  const scenes = [
    { input: '{"data":{"name":"Ada"}}', declaration: 'private Map<String, Object> data;', file: 'java-wrapper-map.jpg', alt: ALT_MAP, caption: CAPTION_MAP },
    { input: '{"data":[{"name":"Ada"}]}', declaration: 'private List<Map<String, Object>> data;', file: 'java-wrapper-list.jpg', alt: ALT_LIST, caption: CAPTION_LIST },
  ];
  for (const { input, declaration, file, alt, caption } of scenes) {
    await page.fill('#jcgInput', input);
    await page.click('#jcgBtn');
    await page.locator('#jcgStatus').filter({ hasText: '生成完成' }).waitFor();
    await page.waitForFunction(
      field => document.querySelector('#jcgOutput')?.value.split('\n').includes(field),
      declaration,
    );
    await shot(page.locator('#jcgOutput'), file, { alt, caption, source: ROUTE, purpose: '展示生成的 Java 字段声明' });
  }
}
