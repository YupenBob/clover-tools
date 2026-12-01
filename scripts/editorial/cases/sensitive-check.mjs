const PINNED = new Date('2026-12-01T12:00:00Z');
const ROUTE = '/tools/daily/sensitive-check/';

const CAPTION_CUSTOM = '「检测结果」中「春风」和后一个「春」高亮，下方列出「春风 × 1」和「春 × 2」。';
const ALT_CUSTOM = '检测结果面板中显示「春风春雨」，下方是命中汇总和两行词频。';
const CAPTION_CLEAR = '「检测结果」中显示「清风过书桌」，下方写着「未检测到敏感词」。';
const ALT_CLEAR = '检测结果面板中显示「清风过书桌」和「未检测到敏感词」。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

  await page.goto(new URL(ROUTE, base).href, { waitUntil: 'load' });
  const input = page.locator('#scInput');
  const custom = page.locator('#scCustom');
  const panel = page.locator('.tool-card-panel').filter({ has: page.locator('#scResult') });
  const detect = async (text, dictionary, expected) => {
    await input.fill(text);
    await custom.fill(dictionary);
    await page.locator('#scBtn').click();
    await page.locator('#scResult').getByText(expected, { exact: true }).waitFor();
  };

  await detect('春风春雨', '春风\n春', '春 × 2');
  await page.locator('#scView > mark').filter({ hasText: '春风' }).waitFor();
  await shot(panel, 'custom-hits.jpg', { alt: ALT_CUSTOM, caption: CAPTION_CUSTOM, source: ROUTE });

  await detect('清风过书桌', '', '未检测到敏感词');
  await shot(panel, 'no-hits.jpg', { alt: ALT_CLEAR, caption: CAPTION_CLEAR, source: ROUTE });
}
