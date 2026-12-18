import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transform } from '@astrojs/compiler';
import { registeredToolSlugs } from '../tool-pipeline/lib/tool-registry.mjs';
import { loadSchema, loadPolicy, validateSchema, validateAgainstPolicy, validatePresentationContract } from '../tool-pipeline/lib/presentation.mjs';
import { imageToAsciiCopies } from '../../src/lib/image-to-ascii-i18n.ts';

const root = new URL('../../', import.meta.url);
const repo = fileURLToPath(root);
const read = file => readFileSync(new URL(file, root), 'utf8');
const config = JSON.parse(read('data/tool-presentation/image-to-ascii.json'));

test('strict schema, policy and tool registration', () => {
  assert.deepEqual(validateSchema(config, loadSchema(repo)), []);
  assert.deepEqual(validateAgainstPolicy(config, loadPolicy(repo)), []);
  assert.ok(registeredToolSlugs(repo).includes('image-to-ascii'));
  assert.deepEqual(validatePresentationContract({ repo, toolSlugs: registeredToolSlugs(repo) }), []);
});

test('all six views declare valid slots and controls with only exit persistent', () => {
  assert.deepEqual(config.controls.filter(control => control.persistent).map(control => control.id), ['exit']);
  assert.deepEqual(Object.keys(config.states).sort(), ['degraded', 'firstLoad', 'fullscreen', 'primary', 'reveal', 'settingsOpen']);
  for (const [state, value] of Object.entries(config.states)) {
    assert.deepEqual(value.slots, ['source', 'result']);
    assert.deepEqual(value.controls, state === 'reveal' ? ['exit', 'pick', 'settings', 'fullscreen'] : ['exit']);
    assert.equal(value.allowText, ['reveal', 'settingsOpen'].includes(state));
    assert.equal(value.allowInteractives, value.allowText);
  }
  assert.equal(config.interaction.autoHideMs, 0);
  assert.ok(config.controls.every(control => control.minHitTargetPx === 44));
});

test('all locale keys and state formats match the declared contract', () => {
  const source = new RegExp(config.primary.slots[0].format.pattern, 'u');
  const result = new RegExp(config.primary.slots[1].format.pattern, 'u');
  for (const [lang, copy] of Object.entries(imageToAsciiCopies)) {
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(imageToAsciiCopies.zh).sort());
    assert.ok(config.i18n.requiredKeys.every(key => copy[key]));
    for (const status of ['sourceEmpty', 'sourceLoading', 'sourceError']) assert.match(copy.sourceLabel + ' · ' + copy[status], source, lang);
    assert.match(copy.sourceLabel + ' · JPG · 8192 × 1 px', source);
    for (const status of ['resultEmpty', 'processing', 'resultError']) assert.match('ASCII · ' + copy[status], result, lang);
    assert.match('ASCII · 8 × 2\n<>&@@   \n........', result);
    assert.doesNotMatch(copy.sourceLabel + ' · PNG · 0 × 4 px', source);
    assert.doesNotMatch('ASCII · 1 × 0', result);
    assert.doesNotMatch('ASCII · 1 × 2\n中', result);
    assert.doesNotMatch('Image to ASCII Art', result);
  }
});

test('five thin routes and static CSS fallback compile', async () => {
  const file = 'src/components/ImageToAscii.astro';
  const source = read(file);
  const compiled = await transform(source, { filename: file });
  assert.deepEqual(compiled.diagnostics.filter(diagnostic => diagnostic.severity === 1), []);
  assert.ok(source.includes('data-presentation-state="firstLoad"'));
  assert.ok(source.includes('#iaStaticHelp:not(:target)'));
  assert.match(source, /href="#iaStaticHelp"/);
  assert.match(source, /href="#iaExit"/);
  for (const locale of ['', 'zh-hant/', 'en/', 'ko/', 'ja/']) {
    const route = read(`src/pages/${locale}tools/fun/image-to-ascii.astro`);
    assert.ok(route.includes('@shared-tool-ui'));
    assert.ok(route.includes('<ImageToAscii lang={lang} />'));
    assert.ok(route.includes('layout="wide" workspace="canvas"'));
  }
});

test('localized registry, descriptions, details and search indexes include the tool', () => {
  const locales = JSON.parse(read('data/i18n-tool-pages.json'));
  assert.ok(JSON.stringify(locales).includes('image-to-ascii'));
  for (const lang of ['en', 'ko', 'ja']) {
    const dictionary = JSON.parse(read(`src/lib/i18n/${lang}.json`));
    const meta = dictionary.tools['image-to-ascii'];
    const content = dictionary.content['image-to-ascii'];
    assert.ok(meta.name && meta.oneLiner && meta.description && meta.keywords.length >= 3);
    assert.ok(content.usage && content.features.length >= 3);
    const detail = content.detail;
    assert.ok(detail.intro && detail.privacy && detail.principles.length >= 1 && detail.pitfalls.length >= 1);
    assert.ok(detail.steps.length >= 3 && detail.examples.length >= 2 && detail.faqs.length >= 2);
  }
  for (const lang of ['', 'zh-hant/', 'en/', 'ko/', 'ja/']) {
    const index = JSON.parse(read(`public/${lang}search-index.json`));
    const match = index.find(entry => entry.slug === 'image-to-ascii');
    assert.ok(match?.built && match.aliases.length >= 3);
  }
});
