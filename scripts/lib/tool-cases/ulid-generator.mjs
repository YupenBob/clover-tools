import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LOCALES, localizedPath } from '../../../config/routes.mjs';
import { ulidCopy, formatUlidText } from '../../../src/lib/ulid-generator-i18n.ts';
import { generateUlids, SORT_SAMPLE } from '../../../src/lib/ulid-generator.ts';
import { snapshotInPage } from '../presentation-check.mjs';

const path = lang => localizedPath('/tools/dev/ulid-generator/', lang);
const csp = readFileSync(new URL('../../../public/_headers', import.meta.url), 'utf8')
  .match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
const config = JSON.parse(readFileSync(new URL('../../../data/tool-presentation/ulid-generator.json', import.meta.url), 'utf8'));
const zero = '0'.repeat(26);
const max = '7' + 'Z'.repeat(25);
const canonical = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const expectedSampleIds = SORT_SAMPLE.toUpperCase().split('\n');
const ordered = [expectedSampleIds[2], expectedSampleIds[3], expectedSampleIds[1], expectedSampleIds[0]];
const orderedCsv = [
  'ulid,timestamp_ms,utc_iso,randomness',
  `${ordered[0]},1,1970-01-01T00:00:00.001Z,000000000000000A`,
  `${ordered[1]},1,1970-01-01T00:00:00.001Z,000000000000000A`,
  `${ordered[2]},1,1970-01-01T00:00:00.001Z,000000000000000B`,
  `${ordered[3]},2,1970-01-01T00:00:00.002Z,0000000000000000`,
  '',
].join('\r\n');
const desktop = { viewport: { width: 1440, height: 980 } };
const mobile = { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const ui = (page, id) => page.locator('#ulid' + id);
const state = (page, value) => page.waitForFunction(expected =>
  document.querySelector('#ulidGenerator')?.dataset.presentationState === expected, value);
const processState = (page, value) => page.waitForFunction(expected =>
  document.querySelector('#ulidGenerator')?.dataset.process === expected, value);
const shot = (page, artifacts, name) => page.screenshot({ path: join(artifacts, `ulid-generator-${name}.png`) });
const shownIds = page => ui(page, 'Rows').locator('code').allTextContents();
const rowNumbers = page => ui(page, 'Rows').locator('button').evaluateAll(nodes => nodes.map(node => Number(node.dataset.line)));
const clipboard = page => page.evaluate(() => navigator.clipboard.readText());
const focus = locator => locator.evaluate(node => node === document.activeElement);
const parse = async (page, text) => {
  await ui(page, 'Input').fill(text);
  await ui(page, 'Parse').click();
  await processState(page, 'success');
};

async function monitor(page) {
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('dialog', async dialog => { issues.push(dialog.type()); await dialog.dismiss(); });
  await page.addInitScript(() => {
    window.ulidSmokeIssues = [];
    document.addEventListener('securitypolicyviolation', event => window.ulidSmokeIssues.push(event.violatedDirective));
    window.addEventListener('unhandledrejection', () => window.ulidSmokeIssues.push('unhandledrejection'));
  });
  return async () => {
    assert.deepEqual(issues, []);
    assert.deepEqual(await page.evaluate(() => window.ulidSmokeIssues ?? []), []);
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

async function exactDownload(page, id, filename, expected) {
  const [download] = await Promise.all([page.waitForEvent('download'), ui(page, id).click()]);
  assert.equal(download.suggestedFilename(), filename);
  assert.deepEqual(await readFile(await download.path()), Buffer.from(expected, 'utf8'));
}

async function quiet(page, expectedState) {
  const snapshot = await page.evaluate(snapshotInPage);
  assert.equal(snapshot.state, expectedState);
  assert.deepEqual(snapshot.texts.map(item => item.text).sort(), ['0 ULID', 'ULID']);
  assert.deepEqual(snapshot.interactives.map(item => item.selector).sort(), ['a#ulidExit', 'textarea#ulidInput']);
  assert.deepEqual(snapshot.surfaces, []);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('h1').isVisible(), false);
}

async function expand(page) {
  await ui(page, 'Exit').press('Enter');
  await state(page, 'reveal');
}

async function checkSeo(page, lang) {
  assert.equal(await page.locator('html').getAttribute('lang'), LOCALES[lang].htmlLang);
  assert.equal(new URL(await page.locator('link[rel="canonical"]').getAttribute('href')).pathname, path(lang));
  for (const [locale, { htmlLang }] of Object.entries(LOCALES)) {
    const href = await page.locator(`link[rel="alternate"][hreflang="${htmlLang}"]`).getAttribute('href');
    assert.equal(new URL(href).pathname, path(locale));
  }
  const fallback = await page.locator('link[rel="alternate"][hreflang="x-default"]').getAttribute('href');
  assert.equal(new URL(fallback).pathname, path('zh'));
}

async function checkInvalid(page, t) {
  await ui(page, 'Input').fill(' ');
  assert.equal(await ui(page, 'PrimaryResult').textContent(), t.emptyResult);
  assert.equal(await ui(page, 'SortStatus').textContent(), '');
  assert.equal(await ui(page, 'DownloadCsv').isDisabled(), true);
  const invalidCharacter = zero.slice(0, 25) + 'I';
  for (const [value, message] of [
    [' ', t.errorEmpty],
    [zero + '\n\n' + invalidCharacter, formatUlidText(t.errorLine, { line: 3, reason: t.errorCharacters })],
    ['8' + zero.slice(1), formatUlidText(t.errorLine, { line: 1, reason: t.errorTimestampOverflow })],
    [Array(101).fill(zero).join('\n'), t.errorTooMany],
    [' '.repeat(8193), t.errorTooLong],
  ]) {
    await ui(page, 'Input').fill(value);
    await ui(page, 'Parse').click();
    await processState(page, 'error');
    assert.equal(await ui(page, 'Input').inputValue(), value);
    assert.equal(await ui(page, 'CopyAll').isDisabled(), true);
    assert.match(await ui(page, 'Errors').textContent(), new RegExp(escapeRegex(message)));
    if (value.includes(invalidCharacter)) {
      await ui(page, 'FirstError').click();
      assert.deepEqual(await ui(page, 'Input').evaluate(node => [
        node === document.activeElement, node.value.slice(node.selectionStart, node.selectionEnd),
      ]), [true, invalidCharacter]);
    }
  }
  await ui(page, 'Count').fill('01');
  await ui(page, 'Count').press('Control+Enter');
  await processState(page, 'error');
  assert.equal(await ui(page, 'ErrorSummary').textContent(), t.errorCount);
  assert.equal(await focus(ui(page, 'Count')), true);
  await parse(page, canonical.toLowerCase());
  assert.equal(await ui(page, 'Utc').textContent(), '2016-07-30T23:54:10.259Z');
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function assertFits(page) {
  const problems = await page.evaluate(() => {
    const root = document.querySelector('#ulidGenerator');
    const controls = [...root.querySelectorAll('a, button, textarea, input, select')].filter(node => node.checkVisibility());
    const bounds = controls.map(node => ({
      name: node.id || node.dataset.line, rect: node.getBoundingClientRect(), group: node.closest('#ulidRows'),
    }));
    const overflows = bounds.filter(({ rect }) => rect.left < -1 || rect.right > innerWidth + 1);
    const overlaps = bounds.flatMap(({ name, rect, group }, index) =>
      bounds.slice(index + 1).filter(({ rect: other, group: otherGroup }) => {
        if (group && otherGroup !== group || otherGroup && group !== otherGroup) return false;
        return Math.min(rect.right, other.right) - Math.max(rect.left, other.left) > 1 &&
          Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top) > 1;
      }).map(other => [name, other.name]));
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      workspaceScroll: root.scrollWidth - root.clientWidth,
      overflows: overflows.map(({ name }) => name),
      overlaps,
    };
  });
  assert.ok(problems.scroll <= 1 && problems.workspaceScroll <= 1, JSON.stringify(problems));
  assert.deepEqual(problems.overflows, []);
  assert.deepEqual(problems.overlaps, []);
}

export async function run({ run, remember, base, artifacts }) {
  for (const lang of Object.keys(LOCALES)) {
    const t = ulidCopy[lang];
    await run(`ulid-generator ${lang} CSP, core flow and invalid input`, desktop, async (page, context) => {
      await remember(context, lang);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const checkIssues = await monitor(page);
      await open(page, base, lang);
      await state(page, 'primary');
      await quiet(page, 'primary');
      await checkSeo(page, lang);
      await expand(page);
      assert.equal(await ui(page, 'Parse').textContent(), t.parse);
      assert.equal(await ui(page, 'Generate').textContent(), t.generate);
      assert.equal(await ui(page, 'Count').inputValue(), '10');
      assert.equal(await page.locator('h1').isVisible(), true);
      const requests = [];
      page.on('request', request => {
        const { origin } = new URL(request.url());
        // 同源文档/资源（含 Astro 关联链接预取）不算网络访问；只统计 xhr/fetch 与跨域请求。
        if (!['xhr', 'fetch'].includes(request.resourceType()) && origin === new URL(base).origin) return;
        requests.push(request.url());
      });
      await ui(page, 'Count').fill('3');
      await ui(page, 'Generate').click();
      await processState(page, 'success');
      const ids = await shownIds(page);
      assert.equal(ids.length, 3);
      assert.ok(ids.every(id => /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(id)));
      assert.ok(ids[0] < ids[1] && ids[1] < ids[2]);
      assert.equal(await ui(page, 'SortStatus').textContent(), t.strictAscending);
      await ui(page, 'CopyAll').click();
      await ui(page, 'ExportStatus').waitFor();
      assert.equal(await clipboard(page), ids.join('\n'));
      await ui(page, 'Sample').click();
      assert.equal(await ui(page, 'Input').inputValue(), SORT_SAMPLE);
      await processState(page, 'empty');
      await ui(page, 'Input').press('Control+Enter');
      await processState(page, 'success');
      assert.deepEqual(await shownIds(page), expectedSampleIds);
      await ui(page, 'Rows').locator('[data-line="4"]').click();
      assert.equal(await ui(page, 'RandomPart').textContent(), '000000000000000A');
      const originalReport = await ui(page, 'SortIssues').locator('li').allTextContents();
      assert.equal(originalReport.length, 4);
      assert.ok(originalReport.includes(formatUlidText(t.duplicateIssue, { line: 4, first: 3 })));
      assert.deepEqual(await ui(page, 'SortCounts').locator('li').allTextContents(), [
        formatUlidText(t.lexicalDrops, { count: 2 }), formatUlidText(t.timeRegressions, { count: 1 }),
        formatUlidText(t.duplicates, { count: 1 }),
      ]);
      await ui(page, 'Order').selectOption('ascending');
      assert.deepEqual(await rowNumbers(page), [3, 4, 2, 1]);
      assert.equal(await ui(page, 'Rows').locator('[aria-pressed="true"]').getAttribute('data-line'), '4');
      assert.deepEqual(await ui(page, 'SortIssues').locator('li').allTextContents(), originalReport);
      await ui(page, 'CopySelected').click();
      await ui(page, 'ExportStatus').waitFor();
      assert.equal(await clipboard(page), ordered[1]);
      await ui(page, 'CopyAll').click();
      await ui(page, 'ExportStatus').waitFor();
      assert.equal(await clipboard(page), ordered.join('\n'));
      await exactDownload(page, 'DownloadTxt', 'ulids.txt', ordered.join('\n'));
      await exactDownload(page, 'DownloadCsv', 'ulids.csv', orderedCsv);
      await shot(page, artifacts, lang + '-sorted');
      await checkInvalid(page, t);
      await ui(page, 'Clear').click();
      await processState(page, 'empty');
      assert.equal(await ui(page, 'Input').inputValue(), '');
      assert.equal(await ui(page, 'PrimaryResult').textContent(), '0 ULID');
      assert.equal(await ui(page, 'Count').inputValue(), '10');
      assert.equal(await ui(page, 'TimeSource').inputValue(), 'current');
      assert.equal(await ui(page, 'Order').inputValue(), 'original');
      assert.equal(await ui(page, 'CopyAll').isDisabled(), true);
      assert.deepEqual(requests, []);
      await checkIssues();
    });

    await run(`ulid-generator ${lang} 360px dark touch and focus`, { ...mobile, colorScheme: 'dark' }, async (page, context) => {
      await remember(context, lang);
      const checkIssues = await monitor(page);
      await open(page, base, lang);
      await state(page, 'primary');
      await quiet(page, 'primary');
      await assertFits(page);
      await ui(page, 'Exit').tap();
      await state(page, 'reveal');
      await assertFits(page);
      await ui(page, 'SettingsToggle').tap();
      await state(page, 'settingsOpen');
      assert.equal(await ui(page, 'FixedTime').isDisabled(), true);
      await ui(page, 'TimeSource').selectOption('fixed');
      await page.keyboard.press('Tab');
      assert.equal(await focus(ui(page, 'FixedTime')), true);
      assert.equal(await ui(page, 'FixedTime').evaluate(node => getComputedStyle(node).outlineStyle), 'solid');
      await assertFits(page);
      await ui(page, 'FixedTime').fill('-1');
      await ui(page, 'Generate').tap();
      await processState(page, 'error');
      assert.equal(await focus(ui(page, 'FixedTime')), true);
      assert.equal(await ui(page, 'Live').textContent(), t.errorTimestamp);
      await assertFits(page);
      await ui(page, 'FixedTime').fill('0');
      await page.keyboard.press('F2');
      await state(page, 'reveal');
      assert.equal(await ui(page, 'FixedTime').isVisible(), false);
      await ui(page, 'Generate').tap();
      await processState(page, 'success');
      assert.equal(await ui(page, 'Utc').textContent(), '1970-01-01T00:00:00.000Z');
      await assertFits(page);
      await shot(page, artifacts, lang + '-dark-touch');
      await page.keyboard.press('Escape');
      await state(page, 'primary');
      assert.equal(await focus(ui(page, 'Exit')), true);
      await checkIssues();
    });
  }

  await run('ulid-generator no-js CSS reference and closing', { ...mobile, javaScriptEnabled: false }, async (page, context) => {
    await remember(context, 'zh');
    await open(page, base, 'zh');
    await quiet(page, 'firstLoad');
    assert.equal(await ui(page, 'Generate').isVisible(), false);
    await ui(page, 'Exit').tap();
    await ui(page, 'Static').waitFor();
    assert.ok((await ui(page, 'Static').textContent()).includes(ulidCopy.zh.noscript));
    await assertFits(page);
    await shot(page, artifacts, 'no-js');
    await ui(page, 'Static').locator('a').tap();
    await quiet(page, 'firstLoad');
  });

  await run('ulid-generator pointer idle, focus hold, keyboard and native fullscreen', desktop, async (page, context) => {
    await remember(context, 'en');
    const checkIssues = await monitor(page);
    await page.clock.install();
    await open(page, base, 'en');
    await state(page, 'primary');
    await page.mouse.move(25, 25);
    await state(page, 'reveal');
    await page.clock.fastForward(config.interaction.autoHideMs + 100);
    await state(page, 'primary');
    await page.keyboard.press('F2');
    await state(page, 'settingsOpen');
    await page.clock.fastForward(config.interaction.autoHideMs + 100);
    await state(page, 'settingsOpen');
    await page.keyboard.press('F2');
    await state(page, 'primary');
    await ui(page, 'Input').focus();
    await state(page, 'reveal');
    await page.clock.fastForward(config.interaction.autoHideMs + 100);
    await state(page, 'reveal');
    await page.keyboard.press('Escape');
    await state(page, 'primary');
    assert.equal(await focus(ui(page, 'Exit')), true);

    await page.keyboard.press('F10');
    await page.waitForFunction(() => ['fullscreen', 'degraded'].includes(document.querySelector('#ulidGenerator').dataset.presentationState));
    const native = await page.evaluate(() => document.fullscreenElement?.id === 'ulidGenerator');
    assert.equal(await ui(page, 'Generator').getAttribute('data-presentation-mode'), native ? 'fullscreen' : 'fallback');
    await expand(page);
    assert.equal(await ui(page, 'Reveal').getByRole('heading', { name: ulidCopy.en.help }).isVisible(), true);
    await ui(page, 'Collapse').click();
    if (native) {
      await state(page, 'fullscreen');
      await page.keyboard.press('Escape');
      await state(page, 'primary');
    } else await state(page, 'degraded');
    await checkIssues();
  });

  for (const [timezoneId, expected] of [
    ['America/New_York', '2026-12-05 19:00:00.000 America/New_York (UTC−05:00)'],
    ['Asia/Seoul', '2026-12-06 09:00:00.000 Asia/Seoul (UTC+09:00)'],
  ]) {
    await run(`ulid-generator UTC, midnight and extrema in ${timezoneId}`, { ...desktop, timezoneId }, async (page, context) => {
      await remember(context, 'en');
      const checkIssues = await monitor(page);
      await open(page, base, 'en');
      await state(page, 'primary');
      await expand(page);
      await parse(page, '01M94ACZ000000000000000000');
      assert.equal(await ui(page, 'Utc').textContent(), '2026-12-06T00:00:00.000Z');
      assert.equal(await ui(page, 'Local').textContent(), expected);
      if (timezoneId === 'America/New_York') {
        for (const [time, offset] of [['05:30', '04:00'], ['06:30', '05:00']]) {
          const batch = generateUlids(Date.parse(`2026-11-01T${time}Z`), 1, new Uint8Array(10));
          await parse(page, batch.records[0].id);
          assert.equal(await ui(page, 'Local').textContent(), `2026-11-01 01:30:00.000 America/New_York (UTC−${offset})`);
        }
      }
      await parse(page, zero + '\n' + max);
      await ui(page, 'Rows').locator('[data-line="2"]').click();
      assert.equal(await ui(page, 'Utc').textContent(), '+010889-08-02T05:31:50.655Z');
      await exactDownload(page, 'DownloadCsv', 'ulids.csv', [
        'ulid,timestamp_ms,utc_iso,randomness', zero + ',0,1970-01-01T00:00:00.000Z,0000000000000000',
        max + ',281474976710655,+010889-08-02T05:31:50.655Z,ZZZZZZZZZZZZZZZZ', '',
      ].join('\r\n'));
      await checkIssues();
    });
  }

  await run('ulid-generator fixed epoch, offline use, capability failures and late actions', desktop, async (page, context) => {
    await remember(context, 'en');
    const t = ulidCopy.en;
    const checkIssues = await monitor(page);
    await open(page, base, 'en');
    await state(page, 'primary');
    await context.setOffline(true);
    const requests = [];
    page.on('request', request => {
      const { origin } = new URL(request.url());
      // 同源文档/资源（含 Astro 关联链接预取）不算网络访问；只统计 xhr/fetch 与跨域请求。
      if (!['xhr', 'fetch'].includes(request.resourceType()) && origin === new URL(base).origin) return;
      requests.push(request.url());
    });
    await expand(page);
    await page.keyboard.press('F2');
    await state(page, 'settingsOpen');
    await ui(page, 'TimeSource').selectOption('fixed');
    await ui(page, 'FixedTime').fill('0');
    await page.keyboard.press('F2');
    await state(page, 'reveal');
    await ui(page, 'Count').fill('100');
    await ui(page, 'Generate').click();
    await processState(page, 'success');
    const ids = await shownIds(page);
    assert.equal(ids.length, 100);
    assert.ok(ids.every((id, index) => /^0{10}[0-9A-HJKMNP-TV-Z]{16}$/.test(id) && (index === 0 || id > ids[index - 1])));
    assert.equal(await ui(page, 'Utc').textContent(), '1970-01-01T00:00:00.000Z');
    await page.evaluate(() => {
      Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: () => { throw new Error('denied'); } });
      document.querySelector('#ulidGenerator').requestFullscreen = () => Promise.reject(new Error('denied'));
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) },
      });
    });
    await ui(page, 'Generate').click();
    await processState(page, 'error');
    assert.equal(await ui(page, 'ErrorSummary').textContent(), t.cryptoUnavailable);
    await parse(page, SORT_SAMPLE);
    await ui(page, 'Order').selectOption('ascending');
    await exactDownload(page, 'DownloadTxt', 'ulids.txt', ordered.join('\n'));
    await ui(page, 'CopyAll').click();
    await ui(page, 'Manual').waitFor();
    assert.deepEqual(await ui(page, 'ManualText').evaluate(node => [
      node.value, node.selectionStart, node.selectionEnd, node.readOnly, node === document.activeElement,
    ]), [ordered.join('\n'), 0, ordered.join('\n').length, true, true]);
    await page.evaluate(() => { URL.createObjectURL = () => { throw new Error('denied'); }; });
    await ui(page, 'DownloadCsv').click();
    assert.equal(await ui(page, 'ManualText').inputValue(), orderedCsv.replaceAll('\r\n', '\n'));
    assert.equal(await ui(page, 'ExportStatus').textContent(), t.manualDownload);
    assert.equal(await ui(page, 'ManualText').evaluate(node => {
      const clipboardData = new DataTransfer();
      node.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }));
      return clipboardData.getData('text/plain');
    }), orderedCsv);

    await page.keyboard.press('F10');
    await page.waitForFunction(() => document.querySelector('#ulidGenerator').dataset.presentationDegraded?.includes('fullscreen'));
    assert.equal(await ui(page, 'Capability').textContent(), t.fullscreenFallback);
    await page.keyboard.press('Escape');
    await state(page, 'degraded');
    await expand(page);
    await page.evaluate(() => {
      function deferRejection(key) {
        const { promise, reject } = Promise.withResolvers();
        window[key] = () => {
          // This reaction runs after the tool's already registered await continuation.
          const afterHandler = promise.catch(() => {});
          reject(new Error('late denial'));
          return afterHandler;
        };
        return promise;
      }

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => deferRejection('ulidRejectCopy') },
      });
      document.querySelector('#ulidGenerator').requestFullscreen = () => deferRejection('ulidRejectFullscreen');
    });
    await ui(page, 'CopySelected').click();
    await ui(page, 'Clear').click();
    await page.evaluate(() => window.ulidRejectCopy());
    assert.equal(await ui(page, 'Manual').isVisible(), false);
    assert.equal(await ui(page, 'ManualText').inputValue(), '');
    assert.equal(await ui(page, 'PrimaryResult').textContent(), '0 ULID');

    await ui(page, 'Input').fill(canonical);
    const stale = await page.evaluate(async () => {
      const root = document.querySelector('#ulidGenerator');
      const parse = document.querySelector('#ulidParse');
      parse.click();
      parse.click();
      const busy = [root.dataset.process, document.querySelector('#ulidResults').getAttribute('aria-busy'), parse.disabled];
      document.querySelector('#ulidClear').click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return [busy, root.dataset.process, document.querySelector('#ulidPrimaryResult').textContent];
    });
    assert.deepEqual(stale, [['busy', 'true', true], 'empty', '0 ULID']);

    await page.keyboard.press('F10');
    await page.waitForFunction(() => typeof window.ulidRejectFullscreen === 'function');
    await page.keyboard.press('F2');
    await state(page, 'settingsOpen');
    await page.keyboard.press('F2');
    await state(page, 'reveal');
    await ui(page, 'Clear').click();
    await page.evaluate(() => window.ulidRejectFullscreen());
    assert.equal(await ui(page, 'Generator').getAttribute('data-presentation-mode'), 'inline');
    assert.equal(await ui(page, 'Capability').isVisible(), false);
    assert.equal(await ui(page, 'Settings').isVisible(), false);
    assert.deepEqual(requests, []);
    await checkIssues();
  });
}
