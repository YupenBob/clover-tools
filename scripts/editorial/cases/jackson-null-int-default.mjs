const PINNED = new Date('2026-12-08T18:00:00Z');
const ROUTE = '/tools/dev/json-codegen/';
const ALT_ZERO = '输出文本区第一行是 public class Stock，下一行是 private Integer stock;。';
const CAPTION_ZERO = '代码框显示 Stock 类和 private Integer stock;。';
const ALT_NULL = '输出文本区第一行是 public class Stock，下一行是 private Object stock;。';
const CAPTION_NULL = '代码框显示 Stock 类和 private Object stock;。';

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

  await page.goto(`${base}${ROUTE}`, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar, header.site-header { display: none !important; }' });
  await page.selectOption('#jcgLang', 'java');
  await page.fill('#jcgName', 'Stock');

  const scenes = [
    { input: '{"stock":0}', type: 'Integer', file: 'java-stock-zero.jpg', alt: ALT_ZERO, caption: CAPTION_ZERO },
    { input: '{"stock":null}', type: 'Object', file: 'java-stock-null.jpg', alt: ALT_NULL, caption: CAPTION_NULL },
  ];
  for (const { input, type, file, alt, caption } of scenes) {
    await page.fill('#jcgInput', input);
    await page.click('#jcgBtn');
    await page.locator('#jcgStatus').filter({ hasText: '生成完成' }).waitFor();
    await page.waitForFunction(
      declaration => document.querySelector('#jcgOutput')?.value.split('\n').includes(declaration),
      `private ${type} stock;`
    );
    await shot(page.locator('#jcgOutput'), file, {
      alt, caption, source: ROUTE, purpose: '展示 Java 输出中库存字段的类型',
    });
  }
}
