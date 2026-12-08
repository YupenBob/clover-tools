const PINNED = new Date('2026-12-08T12:00:00Z');
const CAPTION_ROUNDTRIP = '输入框中是 Base64 字符串，输出框中显示中文，按钮下方显示「解码完成」。';
const ALT_ROUNDTRIP = '左侧输入框显示 5Lit5paH，按钮下方显示「解码完成」，右侧输出框显示中文。';
const CAPTION_DIAGNOSTICS = '控制台验证输出中列出中文直传的异常名、还原的字节和解码后的中文。';
const ALT_DIAGNOSTICS = '控制台验证输出的三行分别显示 InvalidCharacterError、十六进制字节和中文。';
const ROUTE = '/tools/dev/base64/';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install({ time: PINNED });
  await page.clock.pauseAt(PINNED);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  } catch (error) {
    const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (zone !== 'UTC') throw error;
  }

  await page.goto(base + ROUTE, { waitUntil: 'load' });
  await page.locator('#b64Input').waitFor();
  await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
  await page.evaluate(() => {
    const inputPanel = document.querySelector('#b64Input').closest('.tool-card-panel');
    const outputPanel = document.querySelector('#b64Output').closest('.tool-card-panel');
    const pair = document.createElement('div');
    pair.id = 'btoa-roundtrip-view';
    pair.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:1rem;grid-column:1/-1';
    inputPanel.before(pair);
    pair.append(inputPanel, outputPanel);
    for (const textarea of pair.querySelectorAll('textarea')) {
      textarea.style.cssText = 'height:100px;min-height:100px;resize:none';
    }
  });

  await page.uncheck('#urlSafe');
  await page.fill('#b64Input', '中文');
  await page.click('#encodeBtn');
  await page.waitForFunction(() => document.querySelector('#b64Output').value === '5Lit5paH');
  const encoded = await page.inputValue('#b64Output');
  await page.fill('#b64Input', encoded);
  await page.click('#decodeBtn');
  await page.waitForFunction(() => document.querySelector('#b64Output').value === '中文'
    && document.querySelector('#b64Status').textContent === '解码完成');
  await shot(page.locator('#btoa-roundtrip-view'), 'base64-utf8-roundtrip.jpg', {
    alt: ALT_ROUNDTRIP,
    caption: CAPTION_ROUNDTRIP,
    source: ROUTE,
    purpose: '记录中文经工具页编码再解码后的输入和输出。',
  });

  await page.evaluate((base64) => {
    let errorName;
    try {
      btoa('中文');
    } catch (error) {
      errorName = error.name;
    }
    const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(' ');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (errorName !== 'InvalidCharacterError' || text !== '中文') throw new Error('诊断样本结果不符');

    const lines = [
      'btoa("中文") → ' + errorName,
      'atob("' + base64 + '") → ' + hex,
      'TextDecoder → ' + text,
    ];
    console.info(lines.join('\n'));

    // 将同一次求值的日志回显在页面中，便于 Playwright 用元素截图。
    const panel = document.createElement('section');
    panel.id = 'btoa-console-output';
    panel.style.cssText = 'padding:24px;background:#111827;color:#f3f4f6;border-radius:12px;grid-column:1/-1';
    const heading = document.createElement('h3');
    heading.textContent = '控制台验证输出';
    const pre = document.createElement('pre');
    pre.style.cssText = 'margin:12px 0 0;font:16px/1.7 monospace;color:inherit;background:transparent';
    pre.textContent = lines.join('\n');
    panel.append(heading, pre);
    document.querySelector('#btoa-roundtrip-view').after(panel);
  }, encoded);
  await shot(page.locator('#btoa-console-output'), 'base64-byte-diagnostics.jpg', {
    alt: ALT_DIAGNOSTICS,
    caption: CAPTION_DIAGNOSTICS,
    source: ROUTE,
    purpose: '记录浏览器原生调用的异常名、字节值和 UTF-8 解码结果。',
  });
}
