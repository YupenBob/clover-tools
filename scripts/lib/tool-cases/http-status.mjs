import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { httpStatusLocale } from '../../../src/lib/http-status-i18n.ts';
import { fixedDate, retryDate } from '../../../src/lib/http-status.ts';
import { snapshotInPage } from '../presentation-check.mjs';

const path = lang => localizedPath('/tools/dev/http-status/', lang);
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const el = (page, id) => page.locator('#hs' + id);
const detail = page => el(page, 'Detail');
const result = (page, id) => el(page, 'Results').locator(`[data-hs-entry="${id}"]`);
const tab = (page, id) => el(page, 'Catalogs').locator(`[data-hs-catalog="${id}"]`);
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, `http-status-${name}.png`) });
const state = (page, value) => page.waitForFunction(
  expected => document.querySelector('#hsReference')?.getAttribute('data-presentation-state') === expected,
  value,
);
const hash = page => new URL(page.url()).hash;
const summary = page => el(page, 'StatusSummary').textContent();
const heading = page => detail(page).locator('h2').textContent();
const snippet = page => detail(page).locator('pre code').textContent();
const search = (page, value) => el(page, 'Search').fill(value);
const detailButton = (page, name) => detail(page).getByRole('button', { name, exact: true });
const readClipboard = page => page.evaluate(() => navigator.clipboard.readText());
const overflow = page => page.evaluate(() => (
  document.documentElement.scrollWidth > innerWidth || document.querySelector('#hsReference').scrollWidth >
    document.querySelector('#hsReference').clientWidth + 1
));

const terms = {
  zh: '页面不存在', tw: '頁面不存在', en: 'broken link', ko: '경로 오류', ja: 'リンク切れ',
};
const localizedTitles = {
  zh: 'HTTP 状态码参考', tw: 'HTTP 狀態碼參考', en: 'HTTP Status Code Reference',
  ko: 'HTTP 상태 코드 참고', ja: 'HTTP ステータスコードリファレンス',
};

async function monitor(page) {
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.httpStatusIssues = [];
    document.addEventListener('securitypolicyviolation', event => window.httpStatusIssues.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', () => window.httpStatusIssues.push('unhandledrejection'));
  });
  return async () => {
    assert.deepEqual(dialogs, []);
    assert.deepEqual(await page.evaluate(() => window.httpStatusIssues), []);
  };
}

async function open(page, base, lang, target = '') {
  const url = base + path(lang);
  await page.route(candidate => candidate.origin + candidate.pathname === url, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  const response = await page.goto(url + target, { waitUntil: 'load' });
  assert.equal(response?.status(), 200);
  assert.equal(response.headers()['content-security-policy'], csp);
}

async function quiet(page, expected, label) {
  assert.equal(await summary(page), expected);
  const h1 = page.locator('h1');
  assert.equal(await h1.count(), 1);
  assert.equal(await h1.isVisible(), false);
  const runtime = await page.evaluate(snapshotInPage);
  assert.deepEqual(runtime.texts.map(({ text }) => text), [expected]);
  assert.deepEqual(runtime.interactives.map(({ selector, ariaLabel }) => [selector, ariaLabel]), [['a#hsExit', label]]);
  assert.equal(await el(page, 'StatusSummary').evaluate(node => node.childNodes.length), 1);
}

async function expand(page, byIcon = false) {
  if (byIcon) await el(page, 'Exit').click();
  else await page.keyboard.press('Control+k');
  await state(page, 'reveal');
  assert.equal(await el(page, 'Search').evaluate(node => node === document.activeElement), true);
}

async function seo(page, lang) {
  assert.equal(await page.locator('html').getAttribute('lang'), LOCALES[lang].htmlLang);
  assert.equal(await page.locator('h1').textContent(), localizedTitles[lang]);
  const canonical = new URL(await page.locator('link[rel="canonical"]').getAttribute('href'));
  assert.equal(canonical.pathname, path(lang));
  assert.equal(canonical.search + canonical.hash, '');
  for (const [language, { htmlLang }] of Object.entries(LOCALES)) {
    const link = page.locator(`link[rel="alternate"][hreflang="${htmlLang}"]`);
    assert.equal(await link.count(), 1);
    assert.equal(new URL(await link.getAttribute('href')).pathname, path(language));
  }
  assert.equal(new URL(await page.locator('link[rel="alternate"][hreflang="x-default"]').getAttribute('href')).pathname, path('zh'));
}

export async function run({ run, remember, base, artifacts }) {
  for (const lang of Object.keys(terms)) {
    const { copy: t } = httpStatusLocale(lang);
    await run(`http-status ${lang} desktop core and metadata`, { viewport: { width: 1440, height: 960 } }, async (page, context) => {
      await remember(context, lang);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const checkIssues = await monitor(page);
      await open(page, base, lang, '?from=smoke');
      await state(page, 'primary');
      await quiet(page, '200 OK', t.showReference);
      await seo(page, lang);
      await expand(page, lang === 'zh');
      const example = detail(page).locator('details');
      assert.equal(await example.evaluate(node => node.open), false);
      assert.equal(await example.locator('pre').isVisible(), false);
      assert.equal(await page.getByLabel(t.searchLabel, { exact: true }).count(), 1);
      assert.equal(await page.locator('h1').isVisible(), true);
      assert.equal(await el(page, 'Reveal').locator('.hs-tester').getAttribute('href'), localizedPath('/tools/dev/http-tester/', lang));
      await search(page, terms[lang]);
      assert.equal(await heading(page), '404 Not Found');
      assert.equal(hash(page), '');
      await el(page, 'Search').press('Enter');
      assert.equal(hash(page), '#404');
      const content = await detail(page).textContent();
      for (const label of [t.meaning, t.cause, t.advice, t.cache, t.retry, t.heuristic]) assert.ok(content.includes(label), label);
      assert.equal(await example.evaluate(node => node.open), false);
      await example.locator('summary').click();
      await detailButton(page, t.copyExample).click();
      await el(page, 'CopyFeedback').waitFor({ state: 'visible' });
      assert.equal(await readClipboard(page), await snippet(page));
      await example.locator('summary').click();
      await detailButton(page, t.copyLink).click();
      await el(page, 'CopyFeedback').waitFor({ state: 'visible' });
      assert.equal(await readClipboard(page), base + path(lang) + '#404');
      await shot(page, artifacts, `desktop-${lang}`);

      await search(page, '429');
      await page.keyboard.press('Control+Enter');
      assert.equal(hash(page), '#429');
      assert.ok((await detail(page).textContent()).includes(t.forbidden));
      await detailButton(page, 'Retry-After').click();
      assert.equal(await heading(page), 'Retry-After');
      assert.deepEqual(await detail(page).locator('.hs-value code').allTextContents(), ['120', retryDate]);
      await detail(page).getByRole('button', { name: t.copyValue + ' · 120', exact: true }).click();
      await el(page, 'CopyFeedback').waitFor({ state: 'visible' });
      assert.equal(await readClipboard(page), '120');

      await tab(page, 'method').click();
      assert.equal(await heading(page), 'GET');
      assert.deepEqual(await detail(page).locator('dd p').allTextContents().then(parts => parts.slice(1, 3)), [t.yes, t.yes]);
      await search(page, 'post');
      assert.equal(await heading(page), 'POST');
      assert.deepEqual(await detail(page).locator('dd p').allTextContents().then(parts => parts.slice(1, 3)), [t.no, t.no]);
      await search(page, 'patch');
      assert.equal(await heading(page), 'PATCH');
      assert.deepEqual(await detail(page).locator('dd p').allTextContents().then(parts => parts.slice(1, 3)), [t.no, t.no]);
      await tab(page, 'status').click();
      assert.equal(await el(page, 'Search').inputValue(), '429');
      assert.equal(await heading(page), '429 Too Many Requests');
      await tab(page, 'header').click();
      assert.equal(await heading(page), 'Retry-After');
      await search(page, 'eTAG');
      assert.equal(await heading(page), 'ETag');
      assert.match(await detail(page).textContent(), /If-None-Match/);
      await detailButton(page, '304').click();
      assert.equal(await heading(page), '304 Not Modified');
      assert.match(await snippet(page), /\n\n$/);
      assert.ok((await snippet(page)).includes(fixedDate));
      assert.equal(await detailButton(page, 'If-None-Match').count(), 1);
      await checkIssues();
    });

    await run(`http-status ${lang} fragments and history`, {}, async (page, context) => {
      await remember(context, lang);
      const checkIssues = await monitor(page);
      await open(page, base, lang, '#404');
      await state(page, 'primary');
      await quiet(page, '404 Not Found', t.showReference);
      await expand(page);
      assert.equal(await heading(page), '404 Not Found');
      await result(page, '405').click();
      assert.equal(hash(page), '#405');
      assert.match(await snippet(page), /\nAllow: GET, HEAD\n/);
      const historyLength = await page.evaluate(() => history.length);
      await result(page, '405').click();
      assert.equal(await page.evaluate(() => history.length), historyLength);
      await page.goBack();
      await detail(page).getByRole('heading', { name: '404 Not Found' }).waitFor();
      assert.equal(await summary(page), '404 Not Found');
      await page.goForward();
      await detail(page).getByRole('heading', { name: '405 Method Not Allowed' }).waitFor();
      await detailButton(page, 'Allow').click();
      assert.equal(await heading(page), 'Allow');
      await tab(page, 'status').click();
      assert.equal(await heading(page), '405 Method Not Allowed');

      for (const [fragment, error] of [['#499', t.unknownCode], ['#%ZZ', t.invalidFragment]]) {
        await page.evaluate(value => { location.hash = value; }, fragment);
        await page.waitForFunction(expected => document.querySelector('#hsMessage').textContent === expected, error);
        assert.equal(await summary(page), t.noSelection);
        assert.equal(await detail(page).isVisible(), false);
        assert.equal(await el(page, 'Confirm').isDisabled(), true);
        await el(page, 'Clear').click();
        assert.equal(hash(page), '');
        assert.equal(await heading(page), '200 OK');
      }
      await checkIssues();
    });

    const themeFlow = async (page, context, theme) => {
      await remember(context, lang);
      const checkIssues = await monitor(page);
      await open(page, base, lang);
      await state(page, 'primary');
      assert.equal(await overflow(page), false);
      if (theme === 'dark') assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await el(page, 'Exit').tap();
      await state(page, 'reveal');
      await search(page, '208');
      await detail(page).locator('details summary').tap();
      assert.match(await snippet(page), /Already Reported/);
      assert.equal(await overflow(page), false);
      assert.equal(await el(page, 'Results').evaluate(node => node.clientHeight < 225), true);
      await el(page, 'SettingsToggle').tap();
      await state(page, 'settingsOpen');
      assert.equal(await el(page, 'English').evaluate(node => node === document.activeElement), true);
      assert.equal(await overflow(page), false);
      await el(page, 'English').uncheck();
      await el(page, 'CloseSettings').tap();
      await state(page, 'reveal');
      assert.equal(await result(page, '208').locator('.hs-entry-name').count(), 0);
      assert.equal(await el(page, 'SettingsToggle').evaluate(node => node === document.activeElement), true);
      await shot(page, artifacts, `mobile-${theme}-${lang}`);
      await page.keyboard.press('Escape');
      await state(page, 'primary');
      assert.equal(await el(page, 'Exit').evaluate(node => node === document.activeElement), true);
      assert.equal(await el(page, 'Exit').evaluate(node => getComputedStyle(node).outlineStyle), 'solid');
      assert.equal(await summary(page), '208 Already Reported');
      await page.keyboard.press('F2');
      await state(page, 'settingsOpen');
      await page.keyboard.press('F2');
      await state(page, 'primary');
      await page.keyboard.press('F10');
      await state(page, 'fullscreen');
      assert.ok(['fullscreen', 'fallback'].includes(await el(page, 'Reference').getAttribute('data-presentation-mode')));
      await page.keyboard.press('Escape');
      await state(page, 'primary');
      await expand(page);
      assert.equal(await heading(page), '208 Already Reported');
      await checkIssues();
    };
    const mobile = { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true };
    await run(`http-status ${lang} dark 360px`, { ...mobile, colorScheme: 'dark' }, (page, context) => themeFlow(page, context, 'dark'));
    if (lang === 'zh') {
      await run('http-status zh light 360px', { ...mobile, colorScheme: 'light' }, (page, context) => themeFlow(page, context, 'light'));
    }
  }

  await run('http-status validation, filtering and composition', {}, async (page, context) => {
    await remember(context, 'en');
    const t = httpStatusLocale('en').copy;
    const checkIssues = await monitor(page);
    await open(page, base, 'en');
    await expand(page);
    for (const [input, error, invalid] of [
      ['<404>', t.invalidQuery, true], ['404.0', t.invalidQuery, true], ['4e2', t.invalidQuery, true],
      ['x'.repeat(121), t.queryTooLong, true], ['600', t.codeRange, true], ['499', t.unknownCode, false],
      ['zzzzzz', t.noMatches, false],
    ]) {
      await search(page, input);
      assert.equal(await el(page, 'Search').getAttribute('aria-invalid'), String(invalid));
      assert.equal(await el(page, 'Message').textContent(), error);
      assert.equal(await detail(page).isVisible(), false);
      assert.equal(await el(page, 'Confirm').isDisabled(), true);
      assert.equal(await summary(page), t.noSelection);
    }
    await el(page, 'Clear').click();
    await el(page, 'Filters').getByLabel('5xx', { exact: true }).check();
    await search(page, '404');
    assert.equal(await el(page, 'Message').textContent(), t.noMatches);
    await el(page, 'Clear').click();
    assert.equal(await el(page, 'Filters').getByLabel(t.all, { exact: true }).isChecked(), true);
    assert.equal(await heading(page), '200 OK');
    await el(page, 'Search').evaluate(input => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input.value = '４０４';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    });
    assert.equal(await heading(page), '200 OK');
    await el(page, 'Search').dispatchEvent('compositionend');
    assert.equal(await heading(page), '404 Not Found');
    await el(page, 'Search').press('Enter');
    assert.equal(hash(page), '#404');
    await search(page, '405');
    assert.equal(hash(page), '');
    assert.equal(await heading(page), '405 Method Not Allowed');
    await tab(page, 'method').click();
    await search(page, 'zzzzz');
    assert.equal(await detail(page).isVisible(), false);
    await el(page, 'Clear').click();
    assert.equal(await el(page, 'Results').locator('li').count(), 9);
    await checkIssues();
  });

  await run('http-status clipboard rejection and stale result', {}, async (page, context) => {
    await remember(context, 'en');
    const t = httpStatusLocale('en').copy;
    const checkIssues = await monitor(page);
    await page.addInitScript(() => {
      const pending = [];
      window.httpStatusWrites = pending;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: value => new Promise((resolve, reject) => pending.push({ value, resolve, reject })) },
      });
    });
    await open(page, base, 'en', '#404');
    await expand(page);
    await detail(page).locator('details summary').click();
    await detailButton(page, t.copyExample).click();
    await search(page, '405');
    await detailButton(page, t.copyExample).click();
    await page.evaluate(() => window.httpStatusWrites[1].reject(new Error('denied')));
    const manual = el(page, 'Manual');
    await manual.waitFor();
    assert.equal(await manual.inputValue(), await snippet(page));
    assert.deepEqual(await manual.evaluate(node => [
      node.readOnly, node === document.activeElement, node.selectionStart, node.selectionEnd,
    ]), [true, true, 0, (await snippet(page)).length]);
    await page.evaluate(() => window.httpStatusWrites[0].resolve());
    assert.equal(await el(page, 'CopyFeedback').isVisible(), false);
    assert.match(await manual.inputValue(), /^HTTP\/1\.1 405/);
    await search(page, '429');
    assert.equal(await manual.isVisible(), false);
    await checkIssues();
  });

  await run('http-status fullscreen rejection, late resolution and native exit', {}, async (page, context) => {
    await remember(context, 'en');
    const checkIssues = await monitor(page);
    await page.addInitScript(() => {
      let active = null;
      Object.defineProperty(document, 'fullscreenElement', { get: () => active });
      document.exitFullscreen = async () => {
        active = null;
        document.dispatchEvent(new Event('fullscreenchange'));
      };
      Element.prototype.requestFullscreen = function () {
        if (window.httpStatusNative === 'denied') return Promise.reject(new Error('denied'));
        return new Promise(resolve => {
          window.httpStatusFinishFullscreen = () => {
            active = this;
            document.dispatchEvent(new Event('fullscreenchange'));
            resolve();
          };
        });
      };
      window.httpStatusNative = 'denied';
    });
    await open(page, base, 'en');
    await state(page, 'primary');
    await page.keyboard.press('F10');
    await state(page, 'fullscreen');
    assert.equal(await el(page, 'Reference').getAttribute('data-presentation-mode'), 'fallback');
    await page.keyboard.press('Escape');
    await state(page, 'primary');
    await page.evaluate(() => { window.httpStatusNative = 'allowed'; });
    await page.keyboard.press('F10');
    await state(page, 'fullscreen');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.httpStatusFinishFullscreen());
    await state(page, 'primary');
    assert.equal(await page.evaluate(() => document.fullscreenElement), null);
    await expand(page);
    await el(page, 'Fullscreen').click();
    await state(page, 'fullscreen');
    await page.evaluate(() => window.httpStatusFinishFullscreen());
    await page.waitForFunction(() => document.querySelector('#hsReference').dataset.presentationMode === 'fullscreen');
    await page.evaluate(() => document.exitFullscreen());
    await state(page, 'reveal');
    assert.equal(await el(page, 'Fullscreen').evaluate(node => node === document.activeElement), true);
    await checkIssues();
  });

  for (const mode of ['blocked', 'corrupt']) {
    await run(`http-status ${mode} client falls back to SSR links`, {}, async (page, context) => {
      await remember(context, 'en');
      const t = httpStatusLocale('en').copy;
      if (mode === 'blocked') {
        await page.route('**/*', route => route.request().resourceType() === 'script' ? route.abort() : route.continue());
      } else {
        await page.route(url => url.pathname === path('en'), async route => {
          const response = await route.fetch();
          const body = (await response.text()).replace(/(<script[^>]*id="hsData"[^>]*>)[\s\S]*?(<\/script>)/, '$1INVALID$2');
          await route.fulfill({ response, body });
        });
      }
      const response = await page.goto(base + path('en'));
      assert.equal(response?.status(), 200);
      await state(page, mode === 'blocked' ? 'firstLoad' : 'degraded');
      await quiet(page, '200 OK', t.showReference);
      await el(page, 'Exit').click();
      assert.equal(hash(page), '#hsStatic');
      await el(page, 'Static').waitFor();
      assert.equal(await page.locator('h1').isVisible(), false);
      assert.deepEqual(await el(page, 'Static').locator('dl').first().locator('dt').allTextContents(), [
        '200 OK', '304 Not Modified', '404 Not Found', '429 Too Many Requests', '500 Internal Server Error', '503 Service Unavailable',
      ]);
      await shot(page, artifacts, `static-${mode}`);
      await el(page, 'Static').getByRole('link', { name: t.hideReference }).click();
      assert.equal(hash(page), '#hsReference');
      await quiet(page, '200 OK', t.showReference);
    });
  }

  for (const timezoneId of ['Pacific/Kiritimati', 'Pacific/Honolulu']) {
    await run(`http-status offline and fixed dates in ${timezoneId}`, { timezoneId }, async (page, context) => {
      await remember(context, 'en');
      const checkIssues = await monitor(page);
      const localOffset = timezoneId.endsWith('Kiritimati') ? 14 : -10;
      const midnight = Date.UTC(2026, 11, 2) - localOffset * 3_600_000;
      await page.clock.setFixedTime(midnight - 1000);
      await open(page, base, 'en', '#503');
      await state(page, 'primary');
      const requests = [];
      page.on('request', request => {
        if (['xhr', 'fetch'].includes(request.resourceType()) || new URL(request.url()).origin !== new URL(base).origin) {
          requests.push(request.url());
        }
      });
      await context.setOffline(true);
      await page.mouse.move(20, 20);
      await state(page, 'reveal');
      assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
      assert.equal(await heading(page), '503 Service Unavailable');
      const text = await snippet(page);
      assert.ok(text.includes(fixedDate) && text.includes(retryDate));
      await page.clock.setFixedTime(midnight + 1000);
      await search(page, '５０３');
      assert.equal(await snippet(page), text);
      await detailButton(page, 'Retry-After').click();
      assert.equal(await heading(page), 'Retry-After');
      await detailButton(page, '429').click();
      assert.equal(await heading(page), '429 Too Many Requests');
      assert.deepEqual(requests, []);
      await checkIssues();
    });
  }
}
