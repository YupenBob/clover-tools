import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { transform } from '@astrojs/compiler';
import { registeredToolSlugs } from '../tool-pipeline/lib/tool-registry.mjs';
import {
  loadSchema, loadPolicy, validateSchema, validateAgainstPolicy, validatePresentationContract,
} from '../tool-pipeline/lib/presentation.mjs';
import { ulidCopy, formatUlidText } from '../../src/lib/ulid-generator-i18n.ts';
import { parseUlids, utcIso } from '../../src/lib/ulid-generator.ts';

const root = new URL('../../', import.meta.url);
const repo = fileURLToPath(root);
const read = path => readFileSync(new URL(path, root), 'utf8');
const config = JSON.parse(read('data/tool-presentation/ulid-generator.json'));

test('ulid-generator satisfies the strict workspace schema and is registered', () => {
  assert.deepEqual(validateSchema(config, loadSchema(repo)), []);
  assert.deepEqual(validateAgainstPolicy(config, loadPolicy(repo)), []);
  assert.ok(registeredToolSlugs(repo).includes('ulid-generator'));
  assert.deepEqual(validatePresentationContract({ repo, toolSlugs: registeredToolSlugs(repo) }), []);
  assert.equal(config.primary.root, '#ulidGenerator');
  assert.equal(config.profile, 'workspace');
  assert.deepEqual(config.timing, { readyWithinMs: 3000, requireAdvancingTime: false });
  assert.equal(config.interaction.autoHideMs, 8000);
  assert.equal(config.interaction.settingsInitiallyOpen, false);
  assert.deepEqual(config.interaction.revealTriggers, ['pointer', 'focus', 'keyboard']);
  assert.deepEqual(config.interaction.shortcuts, {
    'Control+Enter': 'execute', 'Meta+Enter': 'execute', F2: 'settings', F10: 'fullscreen', Escape: 'exit',
  });
  assert.deepEqual(config.errors, { visualChannel: 'hidden', announcement: 'aria-live', interruptPrimary: false });
});

test('two text slots and five controls match all six views', () => {
  const controls = [
    ['editor', '#ulidInput', 'submit', true, false, 'inputLabel', 'inline'],
    ['exit', '#ulidExit', 'exit', true, true, 'exitWorkspace', 'top-right'],
    ['generate', '#ulidGenerate', 'submit', false, false, 'generate', 'inline'],
    ['parse', '#ulidParse', 'submit', false, false, 'parse', 'inline'],
    ['settings', '#ulidSettingsToggle', 'settings', false, false, 'settings', 'inline'],
  ];
  assert.deepEqual(config.controls, controls.map(([id, selector, role, persistent, iconOnly, i18nKey, placement]) => ({
    id, selector, role, persistent, iconOnly, i18nKey, placement, minHitTargetPx: 44,
  })));
  const quiet = ['firstLoad', 'primary', 'degraded', 'fullscreen'];
  const open = ['reveal', 'settingsOpen'];
  assert.deepEqual(Object.keys(config.states).sort(), [...quiet, ...open].sort());
  for (const state of [...quiet, ...open]) {
    const expanded = open.includes(state);
    assert.deepEqual(config.states[state], {
      slots: ['input-label', 'result-summary'],
      controls: controls.slice(0, expanded ? 5 : 2).map(control => control[0]),
      allowText: expanded, allowInteractives: expanded,
    });
  }
  const [label, summary] = config.primary.slots;
  assert.equal(config.primary.slots.length, 2);
  assert.equal(label.selector, '#ulidInputLabel');
  assert.equal(summary.selector, '#ulidPrimaryResult');
  assert.equal(summary.format.timeZone, 'UTC');
  assert.ok(config.primary.slots.every(slot => slot.required));
  const maximum = parseUlids('7ZZZZZZZZZZZZZZZZZZZZZZZZZ').records[0];
  for (const text of ['0 ULID', `1 ULID · ${maximum.id} · ${utcIso(maximum)}`]) {
    assert.match(text, new RegExp(summary.format.pattern, 'u'));
  }
});

test('all locale keys, interpolation arguments and localized examples match', () => {
  const expected = Object.keys(ulidCopy.zh).sort();
  const placeholders = text => [...text.matchAll(/\{([a-z]+)\}/gi)].map(match => match[1]).sort();
  for (const [lang, terms] of Object.entries(ulidCopy)) {
    assert.deepEqual(Object.keys(terms).sort(), expected);
    assert.ok(config.i18n.requiredKeys.every(key => terms[key]));
    for (const key of expected) {
      const fields = placeholders(terms[key]);
      assert.deepEqual(fields, placeholders(ulidCopy.zh[key]), `${lang}/${key}`);
      const filled = formatUlidText(terms[key], Object.fromEntries(fields.map(field => [field, 'VALUE'])));
      assert.deepEqual(placeholders(filled), []);
      if (fields.length) assert.ok(filled.includes('VALUE'));
    }
    assert.match(terms.inputLabel, new RegExp(config.primary.slots[0].format.pattern));
  }
  assert.equal(ulidCopy.tw.timestamp, '時間戳記');
  assert.equal(ulidCopy.tw.sortCheck, '排序檢查');
  assert.equal(ulidCopy.tw.localTime, '本地時間');
  assert.equal(ulidCopy.tw.copyAll, '複製清單');
  for (const lang of ['en', 'ko', 'ja']) {
    const dictionaries = JSON.parse(read(`src/lib/i18n/${lang}.json`));
    const metadata = dictionaries.tools['ulid-generator'];
    const content = dictionaries.content['ulid-generator'];
    assert.ok(metadata.name && metadata.oneLiner && metadata.description && metadata.keywords.length >= 3);
    assert.ok(content.usage && content.features.length >= 3);
    assert.equal(content.detail.steps.length, 3);
    assert.equal(content.detail.examples.length, 2);
    assert.equal(content.detail.faqs.length, 2);
    assert.equal(content.detail.examples[0].input, '01arz3ndektsv4rrffq69g5fav');
    const localized = JSON.stringify([ulidCopy[lang], metadata, content]);
    if (lang === 'ja') {
      assert.match(localized, /並び順のサンプルを入力/);
      assert.match(content.detail.examples[1].output, /4 行目は 3 行目と重複/);
      assert.doesNotMatch(localized, /批量生成|排序示例|设备当前时间/);
    } else assert.doesNotMatch(localized, /\p{Script=Han}/u);
  }
});

test('shared Astro workspace supplies SSR slots, static fallback and five thin routes', async () => {
  const file = 'src/components/UlidGenerator.astro';
  const source = read(file);
  const compiled = await transform(source, { filename: file });
  assert.deepEqual(compiled.diagnostics.filter(diagnostic => diagnostic.severity === 1), []);
  assert.ok(source.includes('data-presentation-state="firstLoad"'));
  assert.match(source, /<label id="ulidInputLabel" for="ulidInput">\{t\.inputLabel\}<\/label>/);
  assert.match(source, /<p id="ulidPrimaryResult">\{t\.emptyResult\}<\/p>/);
  assert.ok(source.includes('#ulidStatic:target'));
  assert.match(source, /<a href="#ulidGenerator"/);
  for (const locale of ['', 'en/', 'ja/', 'ko/', 'zh-hant/']) {
    const route = read(`src/pages/${locale}tools/dev/ulid-generator.astro`);
    assert.ok(route.includes('@shared-tool-ui'));
    assert.ok(route.includes('layout="wide" workspace="split"'));
    assert.ok(route.includes('<UlidGenerator lang={lang} />'));
  }
});
