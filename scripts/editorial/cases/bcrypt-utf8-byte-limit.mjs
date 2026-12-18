// Two scenes on the actual site. The fixed hash belongs only to the synthetic boundary sample.
const PINNED = new Date('2026-12-18T10:00:00Z');
const PREFIX = '汉'.repeat(23);
const SAMPLE_73 = PREFIX + 'abcd';
const HASH_72 = '$2b$08$xnFVhJsTzsFBTeP3PpgbMeUBHSs8d7k4kUv17cHwuc4LAemuzM69a';

const ALT_BASE64 = '输入内容面板的文本框内是一串汉字和 abcd，下方显示 27 字符 · 73 字节；输出结果面板内是 Base64 文本，下方显示 100 字符 · 73 字节。';
const CAPTION_BASE64 = '输入内容区域显示 27 字符 · 73 字节，输出结果区域显示 100 字符 · 73 字节。';
const ALT_BCRYPT = '校验密码面板内是密码圆点、已知哈希文本框、校验按钮，下方绿色状态文字为密码匹配（cost 8）。';
const CAPTION_BCRYPT = '校验密码面板内有密码圆点、已知哈希文本框、校验按钮，状态条显示密码匹配（cost 8）。';

export default async function ({ page, base, shot }) {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.clock.setFixedTime(PINNED);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

  await page.goto(base + '/tools/dev/base64/', { waitUntil: 'networkidle' });
  await page.fill('#b64Input', SAMPLE_73);
  await page.uncheck('#urlSafe');
  await page.click('#encodeBtn');
  await page.waitForFunction(() =>
    document.querySelector('#b64InStats').textContent.trim() === '27 字符 · 73 字节' &&
    document.querySelector('#b64OutStats').textContent.trim() === '100 字符 · 73 字节' &&
    document.querySelector('#b64Status').textContent.trim() === '编码完成'
  );
  await shot(page.locator('.tool-workspace'), 'base64-73-bytes.jpg', {
    alt: ALT_BASE64, caption: CAPTION_BASE64, source: '/tools/dev/base64/',
    purpose: '显示合成文本编码前的字节统计和编码后的字符统计',
  });

  await page.goto(base + '/tools/dev/bcrypt/', { waitUntil: 'networkidle' });
  await page.fill('#bcCheckPwd', SAMPLE_73);
  await page.fill('#bcCheckHash', HASH_72);
  await page.click('#bcVerify');
  await page.waitForFunction(() =>
    document.querySelector('#bcVerifyStatus').textContent.trim() === '密码匹配（cost 8）'
  );
  await shot(page.locator('.tool-card-panel').filter({ has: page.locator('#bcVerify') }), 'bcrypt-prefix-match.jpg', {
    alt: ALT_BCRYPT, caption: CAPTION_BCRYPT, source: '/tools/dev/bcrypt/',
    purpose: '显示 73 字节合成样本与 72 字节样本的测试哈希匹配时的校验面板',
  });
}
