import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { COUNT_KEYS, TEXT_STATS_SAMPLE } from '../../../src/lib/text-stats.ts';
import { textStatsCopy } from '../../../src/lib/text-stats-i18n.ts';
import { readingDuration, statsSummary } from '../../../src/lib/text-stats-report.ts';
import { snapshotInPage } from '../presentation-check.mjs';

const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const config = JSON.parse(readFileSync(new URL('../../../data/tool-presentation/text-stats.json', import.meta.url), 'utf8'));
const desktop = { viewport: { width: 1440, height: 980 } };
const mobile = { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const path = lang => localizedPath('/tools/daily/text-stats/', lang);
const root = page => page.locator('#textStats');
const ui = (page, id) => page.locator('#textStats' + id);
const hanSpeed = page => ui(page, '-hanPerMinute');
const englishSpeed = page => ui(page, '-englishWordsPerMinute');
const counts = expected => Object.fromEntries(COUNT_KEYS.map((key, index) => [key, expected[index]]));
const sampleCounts = counts([21, 17, 4, 2, 3, 2, 3]);
const state = (page, value) => page.waitForFunction(expected => document.querySelector('#textStats')?.dataset.presentationState === expected, value);
const process = (page, value) => page.waitForFunction(expected => document.querySelector('#textStats')?.dataset.process === expected, value);
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, 'text-stats-' + name + '.png') });
const clipboard = page => page.evaluate(() => navigator.clipboard.readText());
const focused = locator => locator.evaluate(node => node === document.activeElement);
const selection = locator => locator.evaluate(node => [node.selectionStart, node.selectionEnd, node === document.activeElement]);
const renderCounts = page => ui(page, 'Counts').locator('[data-count]').evaluateAll(nodes =>
  Object.fromEntries(nodes.map(node => [node.dataset.count, Number(node.textContent)])));

async function monitor(page) {
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('dialog', async dialog => {
    issues.push(dialog.type());
    await dialog.dismiss();
  });
  await page.addInitScript(() => {
    window.textStatsIssues = [];
    document.addEventListener('securitypolicyviolation', event => window.textStatsIssues.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', () => window.textStatsIssues.push('unhandledrejection'));
  });
  return async () => {
    assert.deepEqual(issues, []);
    assert.deepEqual(await page.evaluate(() => window.textStatsIssues ?? []), []);
  };
}

async function open(page, base, lang) {
  const url = base + path(lang);
  await page.route(url, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  const response = await page.goto(url, { waitUntil: 'load' });
  assert.equal(response?.status(), 200);
  assert.equal(response.headers()['content-security-policy'], csp);
}

async function quiet(page, expectedState, t, summary = statsSummary(t)) {
  await state(page, expectedState);
  const snapshot = await page.evaluate(snapshotInPage);
  assert.deepEqual(snapshot.texts.map(item => item.text).sort(), [t.inputLabel, summary].sort());
  assert.deepEqual(snapshot.interactives.map(item => item.selector).sort(), ['a#textStatsExit', 'textarea#textStatsInput']);
  assert.deepEqual(snapshot.surfaces, []);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('h1').isVisible(), false);
  assert.equal(await ui(page, 'Static').isVisible(), false);
}

async function fits(page) {
  const layout = await page.evaluate(() => {
    const workspace = document.querySelector('#textStats');
    const editor = document.querySelector('#textStatsInput').getBoundingClientRect();
    const summary = document.querySelector('#textStatsSummary').getBoundingClientRect();
    return {
      pageOverflow: document.documentElement.scrollWidth - innerWidth,
      workspaceOverflow: workspace.scrollWidth - workspace.clientWidth,
      editorBeforeSummary: editor.bottom <= summary.top,
      editorWidth: editor.width,
      theme: document.documentElement.dataset.theme,
    };
  });
  assert.ok(layout.pageOverflow <= 0 && layout.workspaceOverflow <= 0, JSON.stringify(layout));
  assert.equal(layout.editorBeforeSummary, true);
  assert.ok(layout.editorWidth > 280);
  assert.equal(layout.theme, 'dark');
}

async function compileReport(page, source) {
  await ui(page, 'Input').fill(source);
  await process(page, 'ready');
}

async function expectSample(page, t, lang, seconds = 2) {
  assert.equal(await ui(page, 'InputLabel').textContent(), t.inputLabel);
  assert.equal(await ui(page, 'Summary').textContent(), statsSummary(t, sampleCounts));
  assert.deepEqual(await renderCounts(page), sampleCounts);
  assert.equal(await ui(page, 'ReadingTime').getAttribute('data-seconds'), String(seconds));
  assert.equal(await ui(page, 'ReadingTime').textContent(), readingDuration(lang, seconds));
  const rows = ui(page, 'Repeats').locator('tr');
  assert.equal(await rows.count(), 1);
  assert.deepEqual(await rows.locator('td').allTextContents(), ['Hello', t.latinKind, '2']);
  assert.equal(await ui(page, 'NoLong').textContent(), t.noLongPassages);
}

async function denyClipboard(page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) },
    });
  });
}

async function assertClear(page) {
  await process(page, 'empty');
  assert.equal(await ui(page, 'Input').inputValue(), '');
  assert.equal(await ui(page, 'ManualText').inputValue(), '');
  assert.equal(await ui(page, 'Manual').isVisible(), false);
  assert.equal(await ui(page, 'ReportData').isVisible(), false);
  assert.equal(await ui(page, 'CopyText').isDisabled(), true);
  assert.equal(await ui(page, 'CopyJson').isDisabled(), true);
  assert.equal(await ui(page, 'Sample').isEnabled(), true);
  assert.equal(await focused(ui(page, 'Input')), true);
}

async function expectInvalidDraft(page, source, t) {
  await ui(page, 'Input').fill(source);
  await process(page, 'invalid');
  assert.equal(await ui(page, 'Input').inputValue(), source);
  assert.equal(await ui(page, 'Input').getAttribute('aria-invalid'), 'true');
  assert.equal(await ui(page, 'Summary').textContent(), statsSummary(t, undefined, true));
  assert.equal(await ui(page, 'Live').textContent(), t.errorTooLong);
  assert.equal(await ui(page, 'AnalysisMessage').textContent(), t.errorTooLong);
  assert.equal(await ui(page, 'ReportData').isVisible(), false);
  assert.equal(await ui(page, 'Repeats').locator('tr').count(), 0);
  assert.equal(await ui(page, 'CopyText').isDisabled(), true);
  assert.equal(await ui(page, 'CopyJson').isDisabled(), true);
}

async function seo(page, lang) {
  assert.equal(await page.locator('html').getAttribute('lang'), LOCALES[lang].htmlLang);
  assert.equal(new URL(await page.locator('link[rel="canonical"]').getAttribute('href')).pathname, path(lang));
  for (const [alternate, { htmlLang }] of Object.entries(LOCALES)) {
    const href = await page.locator(`link[rel="alternate"][hreflang="${htmlLang}"]`).getAttribute('href');
    assert.equal(new URL(href).pathname, path(alternate));
  }
}

export async function run({ run, remember, base, artifacts }) {
  for (const [lang, { htmlLang }] of Object.entries(LOCALES)) {
    const t = textStatsCopy[lang];
    await run(`text-stats ${lang} desktop CSP, reports, validation and IME`, { ...desktop, locale: htmlLang }, async (page, context) => {
      await remember(context, lang);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const checkIssues = await monitor(page);
      await open(page, base, lang);
      await quiet(page, 'primary', t);
      await seo(page, lang);
      await compileReport(page, TEXT_STATS_SAMPLE);
      await ui(page, 'Exit').press('Enter');
      await state(page, 'reveal');
      await expectSample(page, t, lang);
      assert.equal(await page.locator('.stats-reading-coverage').textContent(), t.readingCoverage);
      assert.equal(await page.locator('h1').isVisible(), true);
      assert.equal(await ui(page, 'Sample').isDisabled(), true);

      await ui(page, 'Repeats').getByRole('button').click();
      assert.deepEqual(await selection(ui(page, 'Input')), [4, 9, true]);
      await state(page, 'reveal');
      await page.keyboard.press('F2');
      await state(page, 'settingsOpen');
      assert.equal(await focused(hanSpeed(page)), true);
      await hanSpeed(page).fill('6e2');
      await englishSpeed(page).fill('601');
      await ui(page, 'Settings').getByRole('button', { name: t.applySettings }).click();
      assert.equal(await hanSpeed(page).getAttribute('aria-invalid'), 'true');
      assert.equal(await englishSpeed(page).getAttribute('aria-invalid'), 'true');
      assert.equal(await focused(hanSpeed(page)), true);
      assert.equal(await ui(page, 'AppliedHan').textContent(), '300');
      assert.equal(await ui(page, 'AppliedEnglish').textContent(), '200');
      await hanSpeed(page).fill(' 600 ');
      await englishSpeed(page).fill('600');
      await ui(page, 'Settings').getByRole('button', { name: t.applySettings }).click();
      await process(page, 'ready');
      await expectSample(page, t, lang, 1);
      await page.keyboard.press('F2');
      await state(page, 'reveal');
      assert.deepEqual(await selection(ui(page, 'Input')), [4, 9, true]);

      await ui(page, 'CopyText').click();
      await ui(page, 'CopyStatus').waitFor();
      const plain = await clipboard(page);
      assert.ok(plain.includes(`${t.readingTime}: ${readingDuration(lang, 1)}`));
      assert.ok(plain.includes('Hello × 2'));
      assert.equal(plain.includes(TEXT_STATS_SAMPLE), false);

      await ui(page, 'CopyJson').click();
      await ui(page, 'CopyStatus').waitFor();
      const json = await clipboard(page);
      assert.deepEqual(JSON.parse(json), {
        schemaVersion: 1, counts: sampleCounts,
        reading: { hanPerMinute: 600, englishWordsPerMinute: 600, seconds: 1 },
        excludeStopwords: false,
        repeats: { hanSegmentation: 'available', items: [{ kind: 'latin', term: 'Hello', count: 2 }] },
        readability: { longSentenceCount: 0, longParagraphCount: 0, longSentences: [], longParagraphs: [] },
        unclosedFence: false,
      });
      assert.equal(json.includes(JSON.stringify(TEXT_STATS_SAMPLE)), false);
      await shot(page, artifacts, lang + '-desktop-report');

      await ui(page, 'Method').locator('summary').click();
      for (const related of ['/tools/dev/text-toolbox/', '/tools/dev/diff/']) {
        assert.equal(await ui(page, 'Method').locator(`a[href="${localizedPath(related, lang)}"]`).isVisible(), true);
      }
      await expectInvalidDraft(page, '甲'.repeat(lang === 'zh' ? 140_000 : 50_001), t);

      const composing = await ui(page, 'Input').evaluate(node => {
        node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        node.value = '中';
        node.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
        return document.querySelector('#textStats').dataset.process;
      });
      assert.equal(composing, 'pending');
      await ui(page, 'Input').press('Control+Enter');
      await page.waitForTimeout(250);
      assert.equal(await root(page).getAttribute('data-process'), 'pending');
      assert.equal(await ui(page, 'CopyText').isDisabled(), true);
      await ui(page, 'Input').evaluate((node, text) => {
        node.value = text;
        node.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: text }));
        node.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }, TEXT_STATS_SAMPLE);
      await process(page, 'ready');
      await expectSample(page, t, lang, 1);

      await page.evaluate(() => {
        const editor = document.querySelector('#textStatsInput');
        for (const value of ['First.', 'Second.', 'Last.']) {
          editor.value = value;
          editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
        }
        document.querySelector('#textStatsClear').click();
      });
      await page.waitForTimeout(300);
      await assertClear(page);
      assert.equal(await ui(page, 'Live').textContent(), t.cleared);
      await ui(page, 'Sample').click();
      await process(page, 'ready');
      assert.equal(await ui(page, 'Input').inputValue(), TEXT_STATS_SAMPLE);
      await expectSample(page, t, lang, 1);
      await compileReport(page, 'the THE Echo echo');
      await page.keyboard.press('F2');
      await ui(page, 'Stopwords').check();
      await ui(page, 'Settings').getByRole('button', { name: t.applySettings }).click();
      await process(page, 'ready');
      assert.deepEqual(await ui(page, 'Repeats').locator('button').allTextContents(), ['Echo']);
      await ui(page, 'Reset').click();
      await process(page, 'ready');
      assert.equal(await hanSpeed(page).inputValue(), '300');
      assert.equal(await englishSpeed(page).inputValue(), '200');
      assert.equal(await ui(page, 'Stopwords').isChecked(), false);
      assert.deepEqual(await ui(page, 'Repeats').locator('button').allTextContents(), ['the', 'Echo']);
      await checkIssues();
    });

    await run(`text-stats ${lang} dark 360px touch and manual export`, { ...mobile, locale: htmlLang, colorScheme: 'dark' }, async (page, context) => {
      await remember(context, lang);
      const checkIssues = await monitor(page);
      await open(page, base, lang);
      await quiet(page, 'primary', t);
      await fits(page);
      await ui(page, 'Exit').tap();
      await state(page, 'reveal');
      await ui(page, 'Sample').tap();
      await process(page, 'ready');
      await expectSample(page, t, lang);
      await fits(page);

      await page.keyboard.press('F2');
      await state(page, 'settingsOpen');
      assert.equal(await focused(hanSpeed(page)), true);
      assert.equal(await hanSpeed(page).evaluate(node => getComputedStyle(node).outlineStyle), 'solid');
      assert.equal(await ui(page, 'Settings').locator('label[for="textStats-hanPerMinute"]').textContent(), t.hanSpeed);
      await fits(page);
      await page.keyboard.press('Escape');
      await state(page, 'reveal');

      await compileReport(page, `${'W'.repeat(64)} ${'w'.repeat(64)}.\n${'漢'.repeat(41)}。\n${'w'.repeat(6000)}`);
      assert.equal(await ui(page, 'SentenceTotal').textContent(), '1');
      const longSentence = ui(page, 'Sentences').locator('button');
      assert.equal(await longSentence.getAttribute('data-line'), '2');
      await longSentence.tap();
      assert.deepEqual(await selection(ui(page, 'Input')), [131, 173, true]);
      await fits(page);
      await denyClipboard(page);
      await ui(page, 'CopyText').tap();
      await ui(page, 'ManualText').waitFor();
      const copied = await ui(page, 'ManualText').inputValue();
      assert.ok(copied.includes('W'.repeat(64)));
      assert.deepEqual(await selection(ui(page, 'ManualText')), [0, copied.length, true]);
      assert.equal(await ui(page, 'ManualText').evaluate(node => node.readOnly), true);
      await fits(page);
      await shot(page, artifacts, lang + '-mobile-manual');

      await expectInvalidDraft(page, 'A'.repeat(50_001), t);
      assert.equal(await ui(page, 'ManualText').inputValue(), '');
      await fits(page);
      await shot(page, artifacts, lang + '-mobile-error');
      await ui(page, 'Clear').tap();
      await assertClear(page);
      await checkIssues();
    });

    await run(`text-stats ${lang} category and home search entry`, { ...desktop, locale: htmlLang }, async (page, context) => {
      await remember(context, lang);
      const query = { zh: '在线字数计算器', tw: '在線字數計算器', en: 'word counter', ja: '文字数カウント', ko: '글자 수 세기' }[lang];
      const card = page.locator(`a.tool-card[data-slug="text-stats"][href="${path(lang)}"]`);
      const category = await page.goto(base + localizedPath('/tools/daily/', lang));
      assert.equal(category?.status(), 200);
      await card.waitFor();
      const home = await page.goto(base + localizedPath('/', lang));
      assert.equal(home?.status(), 200);
      const search = page.locator('#toolSearch');
      await search.fill(query);
      await card.waitFor();
      await card.click();
      await page.waitForURL(base + path(lang));
      await quiet(page, 'primary', t);
    });
  }

  await run('text-stats script requests blocked, first-frame slots', desktop, async (page, context) => {
    await remember(context, 'en');
    let blocked = 0;
    await page.route('**/*', route => {
      if (route.request().resourceType() !== 'script') return route.fallback();
      blocked++;
      return route.abort();
    });
    await open(page, base, 'en');
    await quiet(page, 'firstLoad', textStatsCopy.en);
    assert.ok(blocked > 0);
    await shot(page, artifacts, 'ssr');
  });

  await run('text-stats no JavaScript, CSS help on keyboard and touch', { ...mobile, javaScriptEnabled: false }, async (page) => {
    const t = textStatsCopy.zh;
    await open(page, base, 'zh');
    await quiet(page, 'firstLoad', t);
    await page.keyboard.press('Tab');
    assert.equal(await focused(ui(page, 'Exit')), true);
    await quiet(page, 'firstLoad', t);
    await page.keyboard.press('Enter');
    await ui(page, 'Static').waitFor();
    await ui(page, 'Static').getByRole('link', { name: t.collapse }).press('Enter');
    await quiet(page, 'firstLoad', t);
    await ui(page, 'Exit').tap();
    await ui(page, 'Static').waitFor();
    assert.ok((await ui(page, 'Static').textContent()).includes(t.noscript));
    await ui(page, 'Static').getByRole('link', { name: t.collapse }).tap();
    await quiet(page, 'firstLoad', t);
  });

  await run('text-stats transient and pinned views, native and fallback full screen', desktop, async (page, context) => {
    await remember(context, 'zh');
    const t = textStatsCopy.zh;
    const checkIssues = await monitor(page);
    await page.clock.install();
    await open(page, base, 'zh');
    await quiet(page, 'primary', t);
    await page.mouse.move(20, 20);
    await state(page, 'reveal');
    await page.clock.fastForward(config.interaction.autoHideMs + 100);
    await quiet(page, 'primary', t);

    await ui(page, 'Input').focus();
    await state(page, 'reveal');
    await page.clock.fastForward(config.interaction.autoHideMs + 100);
    await state(page, 'reveal');
    await page.keyboard.press('Escape');
    await quiet(page, 'primary', t);
    await ui(page, 'SettingsToggle').evaluate(node => node.focus());
    assert.equal(await focused(ui(page, 'Exit')), true);
    await page.keyboard.press('F2');
    await state(page, 'settingsOpen');
    await page.keyboard.press('F2');
    await quiet(page, 'primary', t);
    assert.equal(await focused(ui(page, 'Exit')), true);

    await ui(page, 'Exit').press('Enter');
    await state(page, 'reveal');
    await page.clock.fastForward(config.interaction.autoHideMs + 100);
    await state(page, 'reveal');
    await page.keyboard.press('F10');
    await state(page, 'fullscreen');
    await page.waitForFunction(() => document.fullscreenElement === document.querySelector('#textStats'));
    assert.equal(await root(page).getAttribute('data-presentation-mode'), 'fullscreen');
    await ui(page, 'Exit').press('Enter');
    await quiet(page, 'primary', t);

    await root(page).evaluate(node => { node.requestFullscreen = () => Promise.reject(new DOMException('Denied', 'NotAllowedError')); });
    await page.keyboard.press('F10');
    await page.waitForFunction(() => document.querySelector('#textStats').dataset.presentationMode === 'fallback');
    await quiet(page, 'fullscreen', t);
    assert.equal(await ui(page, 'Live').textContent(), t.fullscreenFallback);
    assert.ok((await root(page).getAttribute('data-presentation-degraded')).includes('fullscreen'));
    await shot(page, artifacts, 'full-screen-fallback');
    await page.keyboard.press('Escape');
    await quiet(page, 'primary', t);
    assert.equal(await focused(ui(page, 'Exit')), true);
    await checkIssues();
  });

  await run('text-stats unavailable segmentation and English results', desktop, async (page, context) => {
    await remember(context, 'en');
    const t = textStatsCopy.en;
    const checkIssues = await monitor(page);
    await page.addInitScript(() => Object.defineProperty(Intl, 'Segmenter', { configurable: true, value: undefined }));
    await open(page, base, 'en');
    await quiet(page, 'degraded', t);
    await compileReport(page, TEXT_STATS_SAMPLE);
    await state(page, 'reveal');
    await expectSample(page, t, 'en');
    assert.equal(await ui(page, 'Segmentation').textContent(), t.hanSegmentationUnavailable);
    assert.equal(await ui(page, 'Segmentation').isVisible(), true);
    await page.keyboard.press('Escape');
    await quiet(page, 'degraded', t, statsSummary(t, sampleCounts));
    await checkIssues();
  });

  await run('text-stats recoverable analysis error and stale clipboard rejection', desktop, async (page, context) => {
    await remember(context, 'en');
    const t = textStatsCopy.en;
    const checkIssues = await monitor(page);
    await open(page, base, 'en');
    await state(page, 'primary');
    await compileReport(page, TEXT_STATS_SAMPLE);
    await page.evaluate(() => {
      const segment = Intl.Segmenter.prototype.segment;
      Intl.Segmenter.prototype.segment = function (...args) {
        if (window.textStatsBreakSegmentation) throw new Error('simulated error');
        return segment.apply(this, args);
      };
      window.textStatsBreakSegmentation = true;
    });
    await ui(page, 'Input').press('Control+Enter');
    await process(page, 'failed');
    assert.equal(await ui(page, 'ReportData').isVisible(), false);
    assert.equal(await ui(page, 'Live').textContent(), t.analysisError);
    await page.keyboard.press('Escape');
    await quiet(page, 'degraded', t, statsSummary(t, undefined, true));
    await ui(page, 'Exit').press('Enter');
    await page.evaluate(() => { window.textStatsBreakSegmentation = false; });
    await ui(page, 'Retry').click();
    await process(page, 'ready');
    await expectSample(page, t, 'en');

    await page.evaluate(() => {
      window.textStatsWrites = 0;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: {
          writeText: () => new Promise((_, reject) => {
            window.textStatsWrites++;
            window.textStatsRejectCopy = () => reject(new DOMException('Denied', 'NotAllowedError'));
          }),
        },
      });
      document.querySelector('#textStatsCopyText').click();
      document.querySelector('#textStatsCopyJson').click();
    });
    assert.equal(await page.evaluate(() => window.textStatsWrites), 1);
    await ui(page, 'Clear').click();
    await page.evaluate(async () => {
      window.textStatsRejectCopy();
      await Promise.resolve();
    });
    await assertClear(page);
    assert.equal(await ui(page, 'Live').textContent(), t.cleared);
    await checkIssues();
  });

  let reference;
  for (const [timezoneId, beforeMidnight] of [
    ['UTC', '2026-12-07T23:59:50Z'], ['Asia/Tokyo', '2026-12-07T14:59:50Z'],
  ]) {
    await run(`text-stats offline and midnight in ${timezoneId}`, { ...desktop, timezoneId }, async (page, context) => {
      await remember(context, 'en');
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const checkIssues = await monitor(page);
      await page.clock.install({ time: new Date(beforeMidnight) });
      await open(page, base, 'en');
      await state(page, 'primary');
      await page.waitForLoadState('networkidle');
      await context.setOffline(true);
      const requests = [];
      page.on('request', request => requests.push({ url: request.url(), data: request.postData() }));
      const marker = 'PrivateDraftMarker8675309';
      const source = TEXT_STATS_SAMPLE + '\n' + marker + ' https://example.test/' + marker;
      assert.equal(await page.evaluate(() => new Date().getHours()), 23);
      await compileReport(page, source);
      await ui(page, 'CopyJson').click();
      await ui(page, 'CopyStatus').waitFor();
      const before = await clipboard(page);
      await page.clock.fastForward(20_000);
      assert.equal(await page.evaluate(() => new Date().getHours()), 0);
      await ui(page, 'Input').press('Control+Enter');
      await process(page, 'ready');
      await ui(page, 'CopyJson').click();
      await ui(page, 'CopyStatus').waitFor();
      assert.equal(await clipboard(page), before);
      reference ??= before;
      assert.equal(before, reference);
      assert.equal(page.url().includes(marker), false);
      await ui(page, 'Clear').click();
      await assertClear(page);
      assert.deepEqual(requests, []);
      await checkIssues();
    });
  }
}
