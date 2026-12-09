const ROUTE = '/tools/dev/image-to-base64/';
const PINNED = new Date('2026-12-09T12:00:00Z');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAIAAABhdOiYAAAAdUlEQVR4nO3QQQ2AMBQFwZroFS11XCMo4lQHJRzgv4RJVsBm2jGmNrXyg/AAAQIECFBwgAABAgQouAdA19nfrpwDECBAgLICBAgQIECAAAECBAgQIECA6kUAAQIEKChAgD4D+meAAAECBCg4QIAAAQIUHKCbFl+CaIxSHc6JAAAAAElFTkSuQmCC';
const CAPTION_PREVIEW = 'Base64 结果区显示以 data:image/png;base64, 开头的文本，下方有图片预览。';
const ALT_PREVIEW = CAPTION_PREVIEW;
const CAPTION_FIELDS = '对照表显示字段 file 的两行结果，分别为 string 和 File。';
const ALT_FIELDS = CAPTION_FIELDS;

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: new Date(PINNED.getTime() - 5000) });
  await page.clock.pauseAt(PINNED);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    if (await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'UTC') throw error;
  }

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  await page.locator('#i2bFile').setInputFiles({
    name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64'),
  });
  await page.locator('#i2bBtn').click();
  const preview = page.locator('#i2bPreview img');
  await preview.waitFor({ state: 'visible' });
  await preview.evaluate(image => image.decode());
  const output = page.locator('#i2bOutput');
  if (await output.inputValue() !== 'data:image/png;base64,' + PNG) throw new Error('PNG 转换结果与样图不符');
  await shot(page.locator('.tool-card-panel').filter({ has: output }), 'png-preview.jpg', {
    alt: ALT_PREVIEW, caption: CAPTION_PREVIEW, source: ROUTE, purpose: '展示 PNG 的 Data URL 与预览。',
  });

  await page.evaluate(() => {
    const input = document.querySelector('#i2bFile');
    const value = document.querySelector('#i2bOutput').value;
    const text = new FormData();
    text.append('file', value.slice(value.indexOf(',') + 1));
    const binary = new FormData();
    binary.append('file', input.files[0]);
    const textValue = text.get('file');
    const fileValue = binary.get('file');
    if (typeof textValue !== 'string' || !(fileValue instanceof File)) throw new Error('表单类型与对照不符');

    const panel = document.createElement('section');
    panel.id = 'upload-evidence';
    panel.style.cssText = 'width: min(680px, 100%); padding: 24px; background: #fff; color: #16263b; font: 18px system-ui;';
    const title = document.createElement('h2');
    title.textContent = 'FormData 字段对照';
    const table = document.createElement('table');
    table.style.cssText = 'width: 100%; border-collapse: collapse; text-align: left;';
    const head = table.createTHead().insertRow();
    for (const label of ['传入内容', '字段', '读回类型']) {
      const cell = document.createElement('th');
      cell.textContent = label;
      cell.style.padding = '12px';
      head.append(cell);
    }
    const tbody = table.createTBody();
    for (const [label, type] of [['Base64 文本', typeof textValue], ['PNG 文件', fileValue.constructor.name]]) {
      const row = tbody.insertRow();
      for (const value of [label, 'file', type]) {
        const cell = row.insertCell();
        cell.textContent = value;
        cell.style.cssText = 'border-top: 1px solid #ccd6e2; padding: 12px;';
      }
    }
    panel.append(title, table);
    document.querySelector('.tool-workspace').prepend(panel);
  });
  await shot(page.locator('#upload-evidence'), 'field-comparison.jpg', {
    alt: ALT_FIELDS, caption: CAPTION_FIELDS, source: ROUTE, purpose: '展示同名表单字段读回的值类型。',
  });
}
