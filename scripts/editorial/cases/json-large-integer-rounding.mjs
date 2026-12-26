const PINNED = new Date('2026-12-26T12:00:00Z');
const FORMATTER = '/tools/dev/json-formatter/';
const NUMERIC = '{\n  "id": 9007199254740993\n}';
const STRING = '{\n  "id": "9007199254740993"\n}';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  await page.goto(new URL(FORMATTER, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar, header.site-header { display: none !important; }' });

  await page.fill('#jsonInput', NUMERIC);
  await page.click('#formatBtn');
  await page.waitForFunction(() =>
    document.querySelector('#jsonOutput')?.value === '{\n  "id": 9007199254740992\n}',
  );
  await shot(page.locator('.tool-workspace'), 'integer-rounding.jpg', {
    alt: 'A long numeric field changes in the formatted output.',
    caption: 'Formatting the numeric field shows the rounded value.',
    purpose: 'Show a large JSON integer changing during browser parsing and serialization.',
    source: FORMATTER,
  });

  await page.fill('#jsonInput', STRING);
  await page.click('#formatBtn');
  await page.waitForFunction(() =>
    document.querySelector('#jsonOutput')?.value === '{\n  "id": "9007199254740993"\n}',
  );
  await shot(page.locator('.tool-workspace'), 'integer-string.jpg', {
    alt: 'A long number in quotes keeps all digits in the formatted output.',
    caption: 'The quoted string keeps the original digits after formatting.',
    purpose: 'Compare a quoted identifier with a JSON number token.',
    source: FORMATTER,
  });
}
