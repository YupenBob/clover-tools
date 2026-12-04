const PINNED = new Date('2026-12-04T12:00:00Z');
const ROUTE = '/tools/dev/text-toolbox/';

const ALT_RAW = '「处理结果」框显示两行 café，下方写着「2 行（原 2 行）」。';
const CAPTION_RAW = ALT_RAW;
const ALT_NFC = '「处理结果」框显示一行 café，下方写着「1 行（原 2 行）」。';
const CAPTION_NFC = ALT_NFC;

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: new Date(PINNED.getTime() - 60_000) });
  await page.clock.pauseAt(PINNED);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } finally {
    await cdp.detach();
  }

  await page.goto(new URL(ROUTE, base).href, { waitUntil: 'load' });
  await page.addStyleTag({
    content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}'
  });

  const workspace = page.locator('.tool-workspace');
  const composed = 'caf\u00E9';
  const sample = composed + '\ncafe\u0301';
  const scenes = [
    { name: 'raw-dedupe', input: sample, output: sample, stats: '2 行（原 2 行）', alt: ALT_RAW, caption: CAPTION_RAW },
    { name: 'nfc-dedupe', input: sample.normalize('NFC'), output: composed, stats: '1 行（原 2 行）', alt: ALT_NFC, caption: CAPTION_NFC }
  ];

  for (const { name, input, output, stats, alt, caption } of scenes) {
    await page.locator('#ttbInput').fill(input);
    await page.locator('#ttbOp').selectOption('dedupe');
    await page.locator('#ttbBtn').click();
    await page.waitForFunction(({ output, stats }) =>
      document.querySelector('#ttbOutput')?.value === output &&
      document.querySelector('#ttbStats')?.textContent?.trim() === stats,
    { output, stats }, { polling: 100 });
    await shot(workspace, name + '.jpg', { alt, caption, source: ROUTE, purpose: caption });
  }
}
