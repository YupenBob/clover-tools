const SOURCE = '/tools/fun/palette-generator/';
const FIXED_TIME = new Date('2026-11-30T04:00:00Z');
const ALT_DEFAULT = '色板面板显示带 HEX 文本的色块，右侧配色配置中，配色方案选中互补色';
const CAPTION_DEFAULT = '色板与配色配置，方案显示为互补色。';
const ALT_MONOCHROME = '色块由深到浅排列，右侧配色配置中，配色方案选中单色渐变';
const CAPTION_MONOCHROME = '由深到浅排列的色块与选中的单色渐变方案。';

export default async function ({ page, base, shot }) {
  await page.clock.setFixedTime(FIXED_TIME);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

  await page.goto(new URL(SOURCE, base).href);
  const workspace = page.locator('[data-tool="palette-generator"] .tool-workspace');
  const swatches = workspace.locator('#pgPalette .pg-swatch');
  const scheme = workspace.locator('#pgScheme');
  await swatches.nth(4).waitFor({ state: 'visible' });
  await shot(workspace, 'default-palette.jpg', {
    alt: ALT_DEFAULT, caption: CAPTION_DEFAULT, source: SOURCE,
  });

  const firstDefault = await swatches.first().getAttribute('data-hex');
  await scheme.selectOption('mono');
  await workspace.locator(`#pgPalette .pg-swatch:first-child:not([data-hex="${firstDefault}"])`).waitFor({ state: 'visible' });
  await shot(workspace, 'monochrome-palette.jpg', {
    alt: ALT_MONOCHROME, caption: CAPTION_MONOCHROME, source: SOURCE,
  });
}
