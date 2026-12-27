const PINNED = new Date('2026-12-27T12:00:00Z');
const FORMATTER = '/en/tools/dev/json-formatter/';
const INPUT = '{"idText":"9007199254740993","id":9007199254740993}';

const ALT = 'JSON Formatter input and output show a quoted idText field beside an unquoted numeric id field.';
const CAPTION = 'The formatted output keeps the quoted string and numeric fields visible for comparison.';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  await page.goto(new URL(FORMATTER, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });
  await page.locator('#jsonInput').fill(INPUT);
  await page.locator('#formatBtn').click();
  await page.getByText('Formatted successfully.', { exact: true }).waitFor();
  await shot(page.locator('.tool-workspace'), 'json-bigint-stringify-error.jpg', {
    alt: ALT,
    caption: CAPTION,
    source: FORMATTER,
    purpose: 'Compare a quoted decimal string field with an unquoted JSON number field.',
  });
}
