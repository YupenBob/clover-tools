import assert from 'node:assert/strict';

const PINNED = new Date('2026-12-10T12:00:00Z');
const SOURCE = '/tools/dev/url-parse/';
const CAPTION_RAW = '「查询」行显示 ?blob=+/8=，「查询参数」表的 blob 行显示 /8=。';
const ALT_RAW = '上方「URL 结构」表的「查询」行是 ?blob=+/8=，下方「查询参数」表显示 blob 和 /8=。';
const CAPTION_ENCODED = '「查询」行显示 ?blob=%2B%2F8%3D，「查询参数」表的 blob 行显示 +/8=。';
const ALT_ENCODED = '上方「URL 结构」表的「查询」行是 ?blob=%2B%2F8%3D，下方「查询参数」表显示 blob 和 +/8=。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: new Date(PINNED.getTime() - 1000) });
  await page.clock.pauseAt(PINNED);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    const timezone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (timezone !== 'UTC') throw error;
  } finally {
    await cdp.detach();
  }

  await page.goto(new URL(SOURCE, base).href, { waitUntil: 'load' });
  await page.locator('#upInput').waitFor();
  await page.evaluate(() => {
    const structure = document.querySelector('#upTable').closest('.tool-card-panel');
    const parameters = document.querySelector('#upParams').closest('.tool-card-panel');
    const wrapper = document.createElement('div');
    wrapper.id = 'base64-query-panels';
    wrapper.style.cssText = 'display:block;grid-column:1/-1;min-width:0';
    structure.before(wrapper);
    wrapper.append(structure, parameters);
  });

  const scenes = [
    { name: 'raw-plus', query: '?blob=+/8=', value: ' /8=', alt: ALT_RAW, caption: CAPTION_RAW },
    { name: 'encoded-plus', query: '?blob=%2B%2F8%3D', value: '+/8=', alt: ALT_ENCODED, caption: CAPTION_ENCODED },
  ];
  for (const scene of scenes) {
    await page.locator('#upInput').fill('https://example.com/' + scene.query);
    await page.locator('#upBtn').click();
    await page.waitForFunction(
      (query) => [...document.querySelectorAll('#upTable tr')].some(
        (row) => row.cells[0].textContent === '查询' && row.cells[1].textContent === query,
      ),
      scene.query,
      { polling: 50 },
    );
    assert.equal(await page.locator('#upParams th').textContent(), 'blob');
    assert.equal(await page.locator('#upParams td').textContent(), scene.value);
    assert.equal(await page.locator('#upStatus').textContent(), '解析完成，共 1 个查询参数');
    await shot(page.locator('#base64-query-panels'), scene.name + '.jpg', {
      alt: scene.alt,
      caption: scene.caption,
      source: SOURCE,
      purpose: '对照「查询」行与「查询参数」表。',
    });
  }
}
