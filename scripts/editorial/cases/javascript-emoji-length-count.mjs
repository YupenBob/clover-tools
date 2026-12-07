const PINNED = new Date('2026-12-07T00:00:00Z');
const ROUTE = '/tools/dev/unicode-converter/';
const SMILE = '\u{1F600}';
const THUMB = '\u{1F44D}\u{1F3FD}';
const ESCAPE = '\\u{1F44D}\\u{1F3FD}';
const CAPTION_ESCAPE = '输入框显示带肤色的拇指，「结果」框显示两个 Unicode 转义。';
const ALT_ESCAPE = '左侧输入框显示带肤色的拇指，下方有「转 Unicode」按钮和「编码完成」状态。右侧结果框显示拇指与肤色修饰符的转义。';
const CAPTION_COUNTS = '对照表列出笑脸和带肤色的拇指的码元数、码点数和字素簇数。';
const ALT_COUNTS = '表头依次是样本、UTF-16 码元数、码点数、字素簇数。数据行分别显示笑脸和带肤色的拇指及各自的计数。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    if (await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'UTC') throw error;
  }

  await page.goto(new URL(ROUTE, base).href, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });
  await page.locator('#uc2Input').fill(THUMB);
  await page.getByRole('button', { name: '转 Unicode' }).click();
  await page.waitForFunction((expected) => {
    return document.querySelector('#uc2Output')?.value === expected
      && document.querySelector('#uc2Status')?.textContent === '编码完成';
  }, ESCAPE);

  await page.evaluate(() => {
    const workspace = document.querySelector('.tool-workspace');
    const panels = [...workspace.querySelectorAll(':scope > .tool-card-panel')];
    const pair = document.createElement('div');
    pair.id = 'emoji-escape-scene';
    pair.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:16px;grid-column:1/-1';
    workspace.prepend(pair);
    pair.append(...panels);
    for (const id of ['uc2Input', 'uc2Output']) {
      document.getElementById(id).style.cssText = 'height:120px;min-height:120px;resize:none';
    }
  });
  const escapeScene = page.locator('#emoji-escape-scene');
  await shot(escapeScene, 'emoji-escape.jpg', {
    alt: ALT_ESCAPE, caption: CAPTION_ESCAPE, source: ROUTE,
    purpose: '展示站内转换页的输入和 Unicode 转义输出。',
  });

  await page.evaluate(({ smile, thumb }) => {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const panel = document.createElement('section');
    panel.id = 'emoji-counts-scene';
    panel.style.cssText = 'grid-column:1/-1;padding:24px;background:#fff;color:#172033;font:20px system-ui';
    const table = document.createElement('table');
    table.style.cssText = 'width:100%;border-collapse:collapse;text-align:left';
    const header = table.createTHead().insertRow();
    for (const title of ['样本', 'UTF-16 码元数', '码点数', '字素簇数']) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = title;
      header.append(cell);
    }
    const body = table.createTBody();
    for (const [label, text] of [['笑脸', smile], ['带肤色的拇指', thumb]]) {
      const row = body.insertRow();
      for (const value of [`${label} ${text}`, text.length, [...text].length, [...segmenter.segment(text)].length]) {
        row.insertCell().textContent = String(value);
      }
    }
    for (const cell of table.querySelectorAll('th, td')) {
      cell.style.cssText = 'padding:16px;border-bottom:1px solid #dbe2ea';
    }
    panel.append(table);
    document.querySelector('#emoji-escape-scene').replaceWith(panel);
  }, { smile: SMILE, thumb: THUMB });
  await shot(page.locator('#emoji-counts-scene'), 'emoji-counts.jpg', {
    alt: ALT_COUNTS, caption: CAPTION_COUNTS, source: ROUTE,
    purpose: '展示由 JavaScript 示例实时计算的样本读数。',
  });
}
