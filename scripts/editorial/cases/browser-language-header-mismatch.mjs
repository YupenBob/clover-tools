const SOURCE = '/tools/fun/browser-info/';
export const SAMPLE = '/__editorial-language-demo/';
export const PREFERENCES = 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7';
export const ALT_PREFERRED = '「语言」一行显示 zh-CN（zh-CN, en-US）。';
const CAPTION_PREFERRED = ALT_PREFERRED;
export const ALT_EXPLICIT = '本地样例显示 Welcome，下方列出 Accept-Language 和 Content-Language。';
const CAPTION_EXPLICIT = ALT_EXPLICIT;

export function languageSample(url, preferences = '') {
  const available = url.searchParams.has('english-only') ? ['en'] : ['zh-CN', 'en'];
  const explicit = url.searchParams.get('lang');
  // 这个样例只处理给定的中文和英文测试输入。
  const preferred = preferences.split(',')[0].trim() === 'zh-CN' ? 'zh-CN' : 'en';
  const language = [explicit, preferred, ...available].find((value) => available.includes(value));
  const title = language === 'zh-CN' ? '欢迎' : 'Welcome';
  const safeHeader = preferences.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const body = `<!doctype html><html lang="${language}"><meta charset="utf-8">
    <title>本地双语样例</title>
    <style>body { margin: 0; padding: 28px; background: #f4f6fa; color: #162134; font: 18px system-ui; }
    main { max-width: 760px; padding: 26px; background: white; border: 1px solid #c7d0df; border-radius: 10px; }
    h1 { margin: 0 0 22px; } dt { font-weight: 650; } dd { margin: 5px 0 15px; font-family: monospace; }</style>
    <main><h1>${title}</h1><dl><dt>Accept-Language</dt><dd>${safeHeader}</dd>
    <dt>Content-Language</dt><dd>${language}</dd></dl></main></html>`;
  return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-language': language }, body };
}

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.setFixedTime(new Date('2026-12-11T00:00:00Z'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'language', { value: 'zh-CN' });
    Object.defineProperty(navigator, 'languages', { value: Object.freeze(['zh-CN', 'en-US']) });
  });
  await page.goto(new URL(SOURCE, base).href, { waitUntil: 'domcontentloaded' });
  const row = page.locator('#biTable tr').filter({
    has: page.getByRole('rowheader', { name: '语言', exact: true }),
  });
  await row.getByText('zh-CN（zh-CN, en-US）', { exact: true }).waitFor();
  await shot(row, 'preferred-language.jpg', {
    alt: ALT_PREFERRED, caption: CAPTION_PREFERRED, source: SOURCE, purpose: '显示工具页的语言字段',
  });

  const demo = new URL(SAMPLE + '?lang=en', base);
  await page.route(demo.href, async (route) => {
    await route.fulfill(languageSample(demo, PREFERENCES));
  });
  await page.goto(demo.href);
  await page.getByRole('heading', { name: 'Welcome', exact: true }).waitFor();
  await shot(page.locator('main'), 'explicit-english.jpg', {
    alt: ALT_EXPLICIT, caption: CAPTION_EXPLICIT, source: demo.pathname + demo.search,
    purpose: '显示本地双语样例的显式英文选择',
  });
}
