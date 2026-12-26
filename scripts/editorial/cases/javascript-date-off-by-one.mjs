// Screenshot case for the JavaScript date off-by-one guide.
// The same UTC instant is shown in Los Angeles and UTC so the local date shift is visible.
const SAMPLE_SECONDS = '1778371200';
const PINNED = new Date('2026-05-10T00:00:00Z');

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' });
  await page.goto(`${base}/tools/daily/timestamp/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#tsToDateBtn');
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important} header.site-header{display:none!important}' });

  const panel = page.locator('.tool-workspace .tool-card-panel').nth(1);
  const convert = async (timezoneId, localDate) => {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId });
    await page.fill('#tsInput', SAMPLE_SECONDS);
    await page.click('#tsToDateBtn');
    await page.waitForFunction((expectedDate) => {
      const output = document.querySelector('#tsDateOutput')?.value || '';
      return output.includes(`本地时间：${expectedDate}`)
        && output.includes('ISO 时间：2026-05-10T00:00:00.000Z');
    }, localDate);
  };

  await convert('America/Los_Angeles', '2026-05-09');
  await shot(panel, 'los-angeles.jpg', {
    alt: 'Timestamp conversion results in the America/Los_Angeles time zone: local time shows 2026-05-09 and ISO time shows 2026-05-10T00:00:00.000Z.',
    caption: 'The same instant is on May 9 in local time and May 10 in UTC.',
    source: '/tools/daily/timestamp/',
    purpose: 'Show how local date display can fall on the previous day while the UTC instant stays the same.',
  });

  await convert('UTC', '2026-05-10');
  await shot(panel, 'utc.jpg', {
    alt: 'Timestamp conversion results in UTC: both local time and ISO time show 2026-05-10.',
    caption: 'In UTC, the local date and UTC date are both May 10.',
    source: '/tools/daily/timestamp/',
    purpose: 'Compare the local date with the same ISO instant in UTC.',
  });
}
