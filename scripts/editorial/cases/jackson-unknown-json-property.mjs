const PINNED = new Date('2026-12-12T06:00:00Z');
const FORMATTER = '/tools/dev/json-formatter/';
const CODEGEN = '/tools/dev/json-codegen/';
const CAPTION_JSON = '输入 JSON 区显示 name 和 nickname，下方状态显示「JSON 合法，数据完整」。';
const CAPTION_JAVA = '代码框显示 public class Profile 和 private String name;。';
const ALT_JSON = CAPTION_JSON;
const ALT_JAVA = CAPTION_JAVA;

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

  await page.goto(`${base}${FORMATTER}`, { waitUntil: 'load' });
  await page.locator('#jsonInput').fill('{"name":"Ada","nickname":"A"}');
  await page.locator('#validateBtn').click();
  await page.locator('#statusMsg').filter({ hasText: 'JSON 合法，数据完整' }).waitFor();
  await shot(page.locator('section.tool-card-panel').filter({ has: page.locator('#jsonInput') }), 'json-extra-valid.jpg', {
    alt: ALT_JSON, caption: CAPTION_JSON, source: FORMATTER, purpose: '展示新增字段的 JSON 通过语法校验',
  });

  await page.goto(`${base}${CODEGEN}`, { waitUntil: 'load' });
  await page.selectOption('#jcgLang', 'java');
  await page.fill('#jcgName', 'Profile');
  await page.fill('#jcgInput', '{"name":"Ada"}');
  await page.click('#jcgBtn');
  await page.locator('#jcgStatus').filter({ hasText: '生成完成' }).waitFor();
  await page.waitForFunction(() => {
    const lines = document.querySelector('#jcgOutput')?.value.split('\n');
    return lines?.includes('public class Profile {') && lines.includes('private String name;');
  });
  await shot(page.locator('#jcgOutput'), 'java-profile-name.jpg', {
    alt: ALT_JAVA, caption: CAPTION_JAVA, source: CODEGEN, purpose: '展示基线 JSON 生成的 Java 类',
  });
}
