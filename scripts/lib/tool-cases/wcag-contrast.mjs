import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { contrastCopy } from '../../../src/lib/wcag-contrast-i18n.ts';
import { evaluateContrast, parseColor } from '../../../src/lib/wcag-contrast.ts';

const languages = ['zh', 'tw', 'en', 'ko', 'ja'];
const path = (lang) => localizedPath('/tools/dev/wcag-contrast/', lang);
const search = {
  zh: '文字对比度测试', tw: '文字對比度測試', en: 'WCAG contrast checker',
  ko: '웹 접근성 명암비', ja: '文字 コントラスト比',
};
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const halfBlack = 'rgb(0 0 0 / 50%)';
const alphaCss = `--contrast-foreground: ${halfBlack};\n--contrast-background: ${halfBlack};\n--contrast-base: #FFFFFF;`;
const baseCss = '--contrast-foreground: #000000;\n--contrast-background: #FFFFFF;';

const foreground = (page) => page.locator('#wcagForeground');
const background = (page) => page.locator('#wcagBackground');
const ratio = (page) => page.locator('#wcagRatio').textContent();
const button = (page, id) => page.locator(`#wcag${id}`);
const criteria = (page) => page.locator('#wcagChecks li').evaluateAll((nodes) => nodes.map((node) => node.dataset.status));
const applyDark = (page) => page.locator('[data-candidate="dark"] button');
const state = (page, expected) => page.locator(`#wcagContrast[data-presentation-state="${expected}"]`).waitFor({ state: 'visible' });
const shot = (page, artifacts, name) => page.screenshot({
  path: join(artifacts, `wcag-contrast-${name}.png`), fullPage: true,
});

async function monitor(page, transform) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', async (dialog) => {
    errors.push(dialog.type());
    await dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.wcagBrowserErrors = [];
    document.addEventListener('securitypolicyviolation', (event) => window.wcagBrowserErrors.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', (event) => window.wcagBrowserErrors.push(String(event.reason)));
  });
  await page.route('**/tools/dev/wcag-contrast/', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': csp },
      ...(transform ? { body: transform(await response.text()) } : {}),
    });
  });
  return async () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.wcagBrowserErrors), []);
  };
}

async function open(page, base, lang, expected = 'primary') {
  const response = await page.goto(base + path(lang));
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['content-security-policy'], csp);
  await state(page, expected);
  assert.equal(await ratio(page), '4.48:1');
  assert.equal(await foreground(page).inputValue(), '#777777');
  assert.equal(await background(page).inputValue(), '#FFFFFF');
}

async function compact(page) {
  assert.deepEqual(await page.locator('a:visible, input:visible, button:visible, textarea:visible, select:visible, summary:visible')
    .evaluateAll((nodes) => nodes.map((node) => node.id)), ['wcagForeground', 'wcagBackground', 'wcagExit']);
  for (const selector of ['h1', 'body > header', 'body > footer', '.tool-about', '.tool-guide', '#wcagReveal', '#wcagSettings', '#wcagStaticHelp']) {
    assert.equal(await page.locator(selector).isVisible(), false, selector);
  }
}

async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function focused(page, id) {
  assert.equal(await page.evaluate(() => document.activeElement?.id), `wcag${id}`);
}

async function clipboard(page, kind, expected) {
  await page.locator(`[data-copy="${kind}"]`).click();
  await page.locator('#wcagCopyStatus').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
}

export async function run({ run, remember, base, artifacts }) {
  for (const lang of languages) {
    await run(`wcag-contrast-${lang}-core-csp`, { viewport: { width: 1280, height: 800 } }, async (page, context) => {
      await remember(context, lang);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const clean = await monitor(page);
      await open(page, base, lang);
      const t = contrastCopy(lang);
      assert.equal(await page.locator('html').getAttribute('lang'), LOCALES[lang].htmlLang);
      assert.equal(await page.locator('h1').count(), 1);
      assert.equal(new URL(await page.locator('link[rel="canonical"]').getAttribute('href')).pathname, path(lang));
      for (const other of languages) {
        const alt = page.locator(`link[rel="alternate"][hreflang="${LOCALES[other].htmlLang}"]`);
        assert.equal(new URL(await alt.getAttribute('href')).pathname, path(other));
      }
      assert.equal(await page.getByRole('textbox', { name: t.foreground, exact: true }).count(), 1);
      assert.equal(await page.getByRole('textbox', { name: t.background, exact: true }).count(), 1);
      await compact(page);
      assert.ok(await page.evaluate(() => {
        const a = document.querySelector('.wcag-colors').getBoundingClientRect();
        const b = document.querySelector('.wcag-reading').getBoundingClientRect();
        return a.right < b.left && a.y < b.bottom && b.y < a.bottom;
      }));
      await foreground(page).fill('#767676');
      assert.equal(await ratio(page), '4.54:1');
      if (lang === 'en') await page.keyboard.press('Control+Enter');
      else if (lang === 'ja') await page.keyboard.press('Meta+Enter');
      else await button(page, 'Exit').click();
      await state(page, 'reveal');
      assert.equal(await page.locator('h1').isVisible(), true);
      assert.equal(await page.locator('#wcagInputLabel').textContent(), t.inputLabel);
      assert.deepEqual(await criteria(page), ['pass', 'fail', 'pass', 'pass']);
      await foreground(page).fill('#777777');
      assert.deepEqual(await criteria(page), ['fail', 'fail', 'pass', 'fail']);
      await applyDark(page).waitFor({ state: 'visible' });
      if (lang === 'en') await shot(page, artifacts, 'report-and-suggestion');
      await applyDark(page).click();
      assert.equal(await background(page).inputValue(), '#FFFFFF');
      assert.equal((await criteria(page))[0], 'pass');
      assert.ok(evaluateContrast(parseColor(await foreground(page).inputValue()).value, parseColor('#FFFFFF').value).value.ratio >= 4.5);
      await focused(page, 'Foreground');

      await button(page, 'SampleAlpha').click();
      assert.equal(await ratio(page), '2.62:1');
      assert.equal(await button(page, 'EffectiveForeground').textContent(), 'rgb(25% 25% 25%)');
      assert.equal(await button(page, 'EffectiveBackground').textContent(), 'rgb(50% 50% 50%)');
      await clipboard(page, 'foreground', halfBlack);
      await clipboard(page, 'background', halfBlack);
      await clipboard(page, 'css', alphaCss);
      await button(page, 'SettingsToggle').click();
      await state(page, 'settingsOpen');
      await focused(page, 'Base');
      assert.equal(await button(page, 'Base').inputValue(), '#FFFFFF');
      await button(page, 'Size').selectOption('bold');
      await foreground(page).fill('transparent');
      assert.equal(await ratio(page), '1.00:1');
      await foreground(page).fill(halfBlack);
      await button(page, 'Base').fill('#000000');
      assert.equal(await ratio(page), '1.00:1');
      await button(page, 'SettingsClose').click();
      await focused(page, 'SettingsToggle');
      assert.equal(await page.locator('#wcagTarget').textContent(), `${t.target} ≥ 3:1`);

      await background(page).fill('#FFFFFF');
      await foreground(page).fill(' #FF0000 ');
      const colorOf = (id) => button(page, id).evaluate((node) => getComputedStyle(node).color);
      const original = await colorOf('Original');
      const checks = await criteria(page);
      const originalRatio = await ratio(page);
      for (const [model, expected] of [['protan', 'rgb(109, 95, 0)'], ['deutan', 'rgb(163, 144, 0)'], ['tritan', 'rgb(255, 0, 15)']]) {
        await button(page, 'Simulation').selectOption(model);
        assert.equal(await colorOf('Simulated'), expected);
        assert.equal(await colorOf('Original'), original);
        assert.equal(await button(page, 'Original').textContent(), t.previewText);
        assert.equal(await button(page, 'Simulated').textContent(), t.previewText);
        assert.deepEqual(await criteria(page), checks);
        assert.equal(await ratio(page), originalRatio);
      }
      await clipboard(page, 'foreground', '#FF0000');
      if (lang === 'ja') await shot(page, artifacts, 'simulation');

      await button(page, 'Clear').click();
      assert.equal(await ratio(page), '—');
      assert.equal(await button(page, 'IssueText').textContent(), t.empty);
      assert.equal(await foreground(page).inputValue(), '');
      assert.equal(await background(page).inputValue(), '');
      assert.deepEqual(await criteria(page), Array(4).fill('uncomputed'));
      assert.ok((await page.locator('[data-copy]').evaluateAll((nodes) => nodes.every((node) => node.disabled))));
      assert.equal(await applyDark(page).isDisabled(), true);
      assert.equal(await button(page, 'Simulation').inputValue(), 'original');
      assert.equal(await button(page, 'Size').inputValue(), 'normal');
      assert.equal(await button(page, 'Base').inputValue(), '#FFFFFF');
      await foreground(page).fill('#000');
      await background(page).fill('#fff');
      assert.equal(await ratio(page), '21.00:1');
      await button(page, 'SampleBasic').click();
      assert.equal(await ratio(page), '21.00:1');
      await clipboard(page, 'css', baseCss);
      if (lang === 'en') await page.keyboard.press('Escape');
      else await button(page, 'Exit').click();
      await state(page, 'primary');
      await compact(page);
      assert.equal(await ratio(page), '21.00:1');
      await clean();
    });

    await run(`wcag-contrast-${lang}-mobile-dark`, {
      viewport: { width: 360, height: 800 }, colorScheme: 'dark', isMobile: true, hasTouch: true,
    }, async (page, context) => {
      await remember(context, lang);
      await context.addInitScript(() => localStorage.setItem('clover-theme', 'dark'));
      const clean = await monitor(page);
      await open(page, base, lang);
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await fits(page);
      assert.ok(await page.evaluate(() => document.querySelector('.wcag-colors').getBoundingClientRect().bottom
        < document.querySelector('.wcag-reading').getBoundingClientRect().top));
      await button(page, 'Exit').tap();
      await state(page, 'reveal');
      await fits(page);
      await foreground(page).fill('rgb(' + '1'.repeat(118) + ' 0 0)');
      await button(page, 'Check').tap();
      assert.equal(await foreground(page).getAttribute('aria-invalid'), 'true');
      assert.equal(await button(page, 'ForegroundError').textContent(), contrastCopy(lang).range);
      await fits(page);
      await button(page, 'SampleAlpha').tap();
      await button(page, 'SettingsToggle').tap();
      await state(page, 'settingsOpen');
      await fits(page);
      if (lang === 'ko') await shot(page, artifacts, 'ko-mobile-dark-settings');
      await button(page, 'SettingsClose').tap();
      await state(page, 'reveal');
      await clean();
    });

    await run(`wcag-contrast-${lang}-discovery`, {}, async (page, context) => {
      await remember(context, lang);
      assert.equal((await page.goto(base + localizedPath('/tools/dev/', lang))).status(), 200);
      assert.equal(await page.locator(`a.tool-card[href="${path(lang)}"]`).count(), 1);
      assert.equal((await page.goto(base + localizedPath('/', lang))).status(), 200);
      const index = page.waitForResponse((response) => response.url().endsWith('/search-index.json'));
      await page.locator('#toolSearch').fill(search[lang]);
      assert.equal((await index).status(), 200);
      await page.locator(`a.tool-card[href="${path(lang)}"]`).waitFor({ state: 'visible' });
    });
  }

  await run('wcag-contrast-invalid-alpha-picker-and-races', {}, async (page, context) => {
    await remember(context, 'zh');
    const clean = await monitor(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText(text) {
          window.wcagCopySnapshot = text;
          return new Promise((resolve, reject) => {
            window.wcagResolveCopy = resolve;
            window.wcagRejectCopy = reject;
          });
        },
      } });
    });
    await open(page, base, 'zh');
    await button(page, 'Exit').click();
    const t = contrastCopy('zh');
    for (const [value, error] of [['rgb(256,0,0)', 'range'], ['color(display-p3 1 0 0)', 'unsupportedSpace'], ['a'.repeat(129), 'tooLong'], ['rgb(1, 2 3)', 'syntax']]) {
      await foreground(page).fill(value);
      assert.equal(await ratio(page), '—');
      assert.equal(await foreground(page).getAttribute('aria-invalid'), 'true');
      await button(page, 'Check').click();
      assert.equal(await button(page, 'ForegroundError').textContent(), t[error]);
      assert.equal(await page.locator('[data-copy="foreground"]').isDisabled(), true);
      assert.equal(await applyDark(page).isDisabled(), true);
      assert.equal(await button(page, 'Original').textContent(), '—');
    }
    await button(page, 'SampleAlpha').click();
    await button(page, 'ForegroundPicker').evaluate((node) => {
      node.value = '#ff0000';
      node.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await foreground(page).inputValue(), halfBlack);
    await button(page, 'ForegroundPicker').evaluate((node) => node.dispatchEvent(new Event('change', { bubbles: true })));
    assert.equal(await foreground(page).inputValue(), 'rgb(255 0 0 / 50%)');
    await foreground(page).fill(halfBlack);
    await button(page, 'SettingsToggle').click();
    for (const [value, error] of [['transparent', t.baseOpaque], ['', t.fieldEmpty]]) {
      await button(page, 'Base').fill(value);
      assert.equal(await button(page, 'Base').getAttribute('aria-invalid'), 'true');
      assert.equal(await button(page, 'BaseError').textContent(), error);
      assert.equal(await ratio(page), '—');
    }
    await button(page, 'SettingsClose').click();
    assert.equal(await button(page, 'IssueText').textContent(), t.baseRequired);
    await button(page, 'FixBase').click();
    await button(page, 'Base').fill('#FFFFFF');
    await page.keyboard.press('F2');

    await page.locator('[data-copy="css"]').click();
    assert.equal(await page.evaluate(() => window.wcagCopySnapshot), alphaCss);
    await page.evaluate(() => window.wcagRejectCopy(new Error('denied')));
    await button(page, 'ManualArea').waitFor({ state: 'visible' });
    assert.equal(await button(page, 'Manual').inputValue(), alphaCss);
    assert.equal(await button(page, 'CopyStatus').isHidden(), true);
    assert.equal(await button(page, 'Live').textContent(), t.manualCopy);
    await shot(page, artifacts, 'clipboard-fallback');

    await page.locator('[data-copy="css"]').click();
    await button(page, 'Simulation').selectOption('deutan');
    await foreground(page).fill('');
    await page.evaluate(() => window.wcagResolveCopy());
    await button(page, 'Simulation').evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    assert.equal(await ratio(page), '—');
    assert.equal(await button(page, 'Simulated').textContent(), '—');
    assert.equal(await button(page, 'ManualArea').isHidden(), true);
    assert.equal(await button(page, 'CopyStatus').isHidden(), true);
    assert.notEqual(await button(page, 'Live').textContent(), t.copied);

    await button(page, 'SampleBasic').click();
    await foreground(page).evaluate((node) => {
      for (const value of ['#777777', '#FF0000', 'invalid', '#000000']) {
        node.value = value;
        node.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await page.waitForFunction(() => document.querySelector('#wcagSuggestions').getAttribute('aria-busy') === 'false');
    assert.equal(await ratio(page), '21.00:1');
    assert.equal(await button(page, 'SuggestionStatus').textContent(), t.alreadyPasses);
    assert.equal(await applyDark(page).isDisabled(), true);
    await clean();
  });

  await run('wcag-contrast-keyboard-offline-native-fullscreen', { timezoneId: 'Pacific/Kiritimati' }, async (page, context) => {
    await remember(context, 'en');
    const clean = await monitor(page);
    await open(page, base, 'en');
    await page.keyboard.press('Tab');
    await focused(page, 'Foreground');
    await page.keyboard.press('Tab');
    await focused(page, 'Background');
    await page.keyboard.press('Shift+Tab');
    await focused(page, 'Foreground');
    await page.keyboard.press('Tab');
    await focused(page, 'Background');
    await page.keyboard.press('Tab');
    await focused(page, 'Exit');
    await state(page, 'reveal');
    assert.equal(await button(page, 'Exit').evaluate((node) => getComputedStyle(node).outlineStyle), 'solid');
    await page.keyboard.press('Enter');
    await state(page, 'reveal');
    await page.keyboard.press('Escape');
    await state(page, 'primary');
    await focused(page, 'Exit');
    await page.keyboard.press('F2');
    await state(page, 'settingsOpen');
    await focused(page, 'Base');
    await page.keyboard.press('F2');
    await state(page, 'primary');
    await focused(page, 'Exit');
    await page.keyboard.press('F10');
    await state(page, 'fullscreen');
    await page.waitForFunction(() => document.fullscreenElement?.id === 'wcagContrast'
      && document.fullscreenElement.dataset.presentationMode === 'fullscreen');
    assert.equal(await page.locator('#wcagContrast').getAttribute('data-presentation-mode'), 'fullscreen');
    await compact(page);
    await page.keyboard.press('F10');
    await state(page, 'primary');
    await page.waitForFunction(() => !document.fullscreenElement);

    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await context.setOffline(true);
    await foreground(page).fill('#777777');
    await page.keyboard.press('Control+Enter');
    await applyDark(page).click();
    assert.equal((await criteria(page))[0], 'pass');
    assert.deepEqual(requests, []);
    await clean();
  });

  await run('wcag-contrast-fullscreen-denied-and-timezone', { timezoneId: 'Pacific/Honolulu' }, async (page, context) => {
    await remember(context, 'en');
    const clean = await monitor(page);
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new Error('denied'));
    });
    await open(page, base, 'en');
    await page.keyboard.press('F10');
    await state(page, 'fullscreen');
    assert.equal(await page.locator('#wcagContrast').getAttribute('data-presentation-mode'), 'fallback');
    assert.equal(await page.locator('#wcagContrast').getAttribute('data-presentation-degraded'), 'fullscreen');
    assert.equal(await button(page, 'Live').textContent(), contrastCopy('en').fullscreenFallback);
    await compact(page);
    await page.keyboard.press('Escape');
    await state(page, 'primary');
    assert.equal(await ratio(page), '4.48:1');
    await clean();
  });

  await run('wcag-contrast-init-failure-static-help', {}, async (page, context) => {
    await remember(context, 'en');
    const clean = await monitor(page, (html) => {
      const patched = html.replace('id="wcagCopyData"', 'id="wcagBrokenCopyData"');
      assert.notEqual(patched, html);
      return patched;
    });
    await open(page, base, 'en', 'degraded');
    assert.equal(await page.locator('#wcagContrast').getAttribute('data-presentation-degraded'), 'initialization');
    assert.equal(await foreground(page).getAttribute('readonly'), '');
    await compact(page);
    assert.equal(await button(page, 'Live').textContent(), contrastCopy('en').needsScript);
    await button(page, 'Exit').click();
    await button(page, 'StaticHelp').waitFor({ state: 'visible' });
    assert.equal(await ratio(page), '4.48:1');
    await shot(page, artifacts, 'static-help');
    await clean();
  });
}
