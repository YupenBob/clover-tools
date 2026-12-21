const PINNED = new Date('2026-12-21T12:00:00Z');
const HASH = '/en/tools/dev/hash/';
const FORMATTER = '/en/tools/dev/json-formatter/';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);

  await page.goto(new URL(HASH, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });
  await page.locator('#hashInput').fill('{"name":"Ada","role":"admin"}');
  await page.locator('#hashBtn').click();
  await page.getByText('Hash calculated successfully', { exact: true }).waitFor();
  await shot(page.locator('.tool-workspace'), 'hash-order.jpg', {
    alt: 'Hash Generator with compact JSON containing name and role fields, SHA-256 selected, and a hexadecimal digest displayed.',
    caption: 'The Hash Generator displays a SHA-256 digest for JSON with name and role fields.',
    source: HASH,
    purpose: 'Show a JSON input and its SHA-256 digest in the hash tool',
  });

  await page.goto(new URL(FORMATTER, base).href, { waitUntil: 'load' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });
  await page.locator('#jsonInput').fill('{"10":"ten","2":"two","a":"letter"}');
  await page.locator('#sortKeys').check();
  await page.locator('#minifyBtn').click();
  await page.getByText('Minification complete', { exact: true }).waitFor();
  await shot(page.locator('.tool-workspace'), 'sorted-json.jpg', {
    alt: 'JSON Formatter with keys 10, 2, and a in the input, Sort keys selected, and compact JSON in the output.',
    caption: 'The JSON Formatter displays compact output for a numeric-key object.',
    source: FORMATTER,
    purpose: 'Show the formatter with key sorting enabled for a numeric-key JSON object',
  });
}
