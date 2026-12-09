const ROUTE = '/tools/fun/reaction-test/';
const CAPTION_GREEN = '绿色测试区中央显示「点击！」';
const ALT_GREEN = CAPTION_GREEN;
const CAPTION_SCORED = '测试区显示反应时间和再试提示，下方列出本次反应、平均、最佳和次数';
const ALT_SCORED = '测试区中央写着「反应时间 240 ms，点击再来一次」，下方列出本次反应、平均、最佳和次数。';

export default async function ({ page, base, shot }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.clock.install({ time: new Date('2026-12-09T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-09T00:01:00Z'));
  await page.goto(`${base}${ROUTE}`);
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });

  const stage = page.locator('#rtStage');
  const area = page.locator('#rtArea');
  await page.locator('#rtResult .muted').waitFor();
  await page.evaluate(() => { Math.random = () => 0; });
  await area.click();
  await page.clock.runFor(1500);
  await area.getByText('点击！', { exact: true }).waitFor();
  await area.evaluate(async element => {
    getComputedStyle(element).backgroundColor;
    await Promise.all(element.getAnimations().map(animation => animation.finished));
  });
  await shot(stage, 'green.jpg', {
    alt: ALT_GREEN,
    caption: CAPTION_GREEN,
    source: ROUTE,
    purpose: '展示作答信号出现时的测试区。',
  });

  await page.clock.runFor(240);
  await area.click();
  await area.getByText('反应时间 240 ms，点击再来一次', { exact: true }).waitFor();
  await shot(stage, 'scored.jpg', {
    alt: ALT_SCORED,
    caption: CAPTION_SCORED,
    source: ROUTE,
    purpose: '展示一次有效点击之后的成绩区。',
  });
}
