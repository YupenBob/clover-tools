const SOURCE = '/tools/daily/focus-timer/';
const ALT_PAUSED = '计时工作台上方显示「专注」和「已暂停」，大字读数为 00:40，主按钮写着「继续」。';
const CAPTION_PAUSED = '计时工作台显示「已暂停」，主按钮是「继续」';
const ALT_FINISHED = '计时工作台上方显示「专注」和「阶段已结束」，大字读数为 00:00，下方有「开始休息」按钮。';
const CAPTION_FINISHED = '计时工作台显示「阶段已结束」，下方有「开始休息」按钮';

export default async function ({ page, base, shot }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  const fixed = new Date('2026-11-29T10:00:00Z');
  await page.clock.install({ time: new Date(fixed.getTime() - 1000) });
  await page.clock.pauseAt(fixed);
  await page.goto(new URL(SOURCE, base).href);
  await page.locator('#focusTimer[data-ready="true"]').waitFor();
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });

  const workbench = page.locator('.ft-clock');
  const primary = page.locator('#ftPrimary');
  const duration = page.locator('#ft-focus');
  await duration.fill('1');
  await duration.press('Tab');
  await page.locator('#ftAuto').uncheck();
  await primary.click();
  await page.clock.fastForward(20_000);
  await primary.click();
  await page.locator('#focusTimer[data-status="paused"]').waitFor();
  await shot(workbench, 'focus-paused.jpg', {
    alt: ALT_PAUSED, caption: CAPTION_PAUSED, source: SOURCE, purpose: '展示暂停时的剩余时间与继续入口。',
  });

  await primary.click();
  await page.clock.fastForward(40_000);
  await page.locator('#focusTimer[data-status="finished"]').waitFor();
  await shot(workbench, 'focus-finished.jpg', {
    alt: ALT_FINISHED, caption: CAPTION_FINISHED, source: SOURCE, purpose: '展示自然结束后的读数与休息入口。',
  });
}
