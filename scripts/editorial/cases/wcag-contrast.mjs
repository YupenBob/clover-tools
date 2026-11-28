const SOURCE = '/tools/dev/wcag-contrast/';
const FIXED_TIME = new Date('2026-11-28T22:00:00Z');
const ALT_GRAY = '上方是灰字白底的输入框和 4.48:1，下方是文字判定与预览';
const CAPTION_GRAY = '灰字白底的色值、对比度与文字判定。';
const ALT_ALPHA = '上方是双层透明色输入和 2.62:1，下方列出前景与背景的有效色值';
const CAPTION_ALPHA = '双层 Alpha 示例的输入、对比度与有效色值。';

export default async function ({ page, base, shot }) {
  await page.clock.setFixedTime(FIXED_TIME);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

  await page.goto(new URL(SOURCE, base).href);
  const workspace = page.locator('#wcagContrast');
  await workspace.locator('#wcagForeground:not([readonly])').waitFor({ state: 'visible' });
  await page.getByRole('link', { name: '展开工作区' }).click();

  await workspace.locator('#wcagBackground').fill('#FFFFFF');
  await workspace.locator('#wcagForeground').fill('#777777');
  await workspace.locator('#wcagRatio').filter({ hasText: '4.48:1' }).waitFor({ state: 'visible' });
  await workspace.locator('[data-criterion="normalAA"][data-status="fail"]').waitFor({ state: 'visible' });
  await workspace.locator('#wcagSuggestions[aria-busy="false"]').waitFor({ state: 'visible' });
  await shot(workspace, 'gray-threshold.jpg', { alt: ALT_GRAY, caption: CAPTION_GRAY, source: SOURCE });

  await workspace.locator('#wcagSampleAlpha').click();
  await workspace.locator('#wcagRatio').filter({ hasText: '2.62:1' }).waitFor({ state: 'visible' });
  await workspace.locator('#wcagEffectiveForeground').filter({ hasText: 'rgb(25% 25% 25%)' }).waitFor({ state: 'visible' });
  await workspace.locator('#wcagSuggestions[aria-busy="false"]').waitFor({ state: 'visible' });
  await shot(workspace, 'alpha-layers.jpg', { alt: ALT_ALPHA, caption: CAPTION_ALPHA, source: SOURCE });
}
