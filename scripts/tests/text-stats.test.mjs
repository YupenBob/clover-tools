import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeText, COUNT_KEYS, DEFAULT_TEXT_STATS_SETTINGS, MAX_TEXT_LENGTH,
  parseReadingSpeed, TEXT_STATS_SAMPLE, textStatsReport,
} from '../../src/lib/text-stats.ts';

const defaults = DEFAULT_TEXT_STATS_SETTINGS;
const read = (source, settings = defaults, segmenter) => {
  const result = analyzeText(source, settings, segmenter);
  assert.equal(result.ok, true);
  return result;
};
const counts = result => COUNT_KEYS.map(key => result.counts[key]);

test('empty text, Unicode whitespace and physical lines', () => {
  assert.deepEqual(counts(read('')), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(counts(read(' \n')), [2, 0, 0, 0, 0, 0, 2]);
  assert.deepEqual(counts(read('甲  \r\n\t乙\r\n')), [7, 2, 2, 0, 1, 1, 3]);
  assert.deepEqual(counts(read('Cafe\u0301 😀\t')), [8, 6, 0, 1, 1, 1, 1]);
  assert.deepEqual(counts(read('甲\r乙\r\u0085\n丙')), [7, 3, 3, 0, 2, 2, 4]);
});

test('mixed text and ceiling to whole seconds', () => {
  const result = read(TEXT_STATS_SAMPLE);
  assert.deepEqual(counts(result), [21, 17, 4, 2, 3, 2, 3]);
  assert.equal(result.readingSeconds, 2);
  assert.equal(read(TEXT_STATS_SAMPLE, { ...defaults, hanPerMinute: 600, englishWordsPerMinute: 600 }).readingSeconds, 1);
  assert.equal(read('日かな 한글 42 😀', { ...defaults, hanPerMinute: 60 }).readingSeconds, 1);
  assert.equal(read('かな 한글 42 😀').readingSeconds, 0);
});

test('sentence terminators, decimal digits and Latin tokens', () => {
  assert.deepEqual(counts(read('数值 12.5。真的？！')).slice(3, 6), [0, 2, 1]);
  assert.deepEqual(counts(read('？！…')), [3, 3, 0, 0, 0, 0, 1]);
  assert.equal(read('𝟙.𝟚… Next．').counts.sentences, 2);
  const source = 'don’t DON\'T e-mail foo2bar Café CAFE\u0301 Ａ a 100 tiếng Việt かな 한글';
  const result = read(source);
  assert.equal(result.counts.englishWords, 11);
  assert.deepEqual(result.repeats.map(({ term, count }) => [term, count]), [['don’t', 2], ['Café', 2], ['Ａ', 2]]);
});

test('masks URLs and fenced code, retaining punctuation and normalized positions', () => {
  const source = 'Hi. https://e.test/a?q=1!\n```js\nconst x = 42;\n```\n好。';
  assert.deepEqual(counts(read(source)), [52, 44, 1, 1, 2, 2, 5]);
  const open = read(source.replace('\n```\n', '\n'));
  assert.equal(open.unclosedFence, true);
  assert.deepEqual(counts(open).slice(2), [0, 1, 1, 1, 4]);
  const extra = '   ~~~~lang\r\n~~~\r\n````\r\n~~~~ x\r\n ~~~~~\t\r\n' +
    'Start HTTPS://example.test/甲)]}! echo。\r\n[echo](http://x.test) 裸域名.test';
  const result = read(extra);
  assert.equal(result.unclosedFence, false);
  assert.equal(result.counts.hanCharacters, 3);
  assert.equal(result.counts.englishWords, 4);
  assert.equal(result.counts.sentences, 4);
  const normalized = extra.replaceAll('\r\n', '\n');
  assert.deepEqual(result.repeats[0], {
    kind: 'latin', term: 'echo', count: 2, start: normalized.indexOf('echo'), end: normalized.indexOf('echo') + 4,
  });
  assert.equal(read('xhttps://hello world.').counts.englishWords, 3);
  assert.equal(read('Khttps://only.test').counts.englishWords, 1);
  assert.equal(read('甲 https://only.test\n乙').counts.paragraphs, 1);
  assert.equal(read('https://only.test').counts.paragraphs, 0);
  assert.equal(read('    ``` code\nword').counts.englishWords, 2);
});

test('repeats retain the first spelling and are sorted by frequency then source order', () => {
  assert.deepEqual(read('Echo echo. Echo again.').repeats, [{ kind: 'latin', term: 'Echo', count: 3, start: 0, end: 4 }]);
  const source = 'the THE cat Cat 的 的 花 花';
  const unfiltered = read(source);
  const filtered = read(source, { ...defaults, excludeStopwords: true });
  assert.deepEqual(unfiltered.repeats.map(({ term, count }) => [term, count]), ['the', 'cat', '的', '花'].map(term => [term, 2]));
  assert.deepEqual(filtered.repeats.map(item => item.term), ['cat', '花']);
  assert.deepEqual(counts(filtered), counts(unfiltered));
  assert.equal(filtered.readingSeconds, unfiltered.readingSeconds);
  const letters = 'abcdefghijk';
  assert.equal(read([...letters].map(letter => letter + ' ' + letter).join(' ')).repeats.map(item => item.term).join(''), 'abcdefghij');
  assert.deepEqual(read(('a'.repeat(65) + ' ').repeat(2)).repeats, []);
  assert.deepEqual(read('与 與 与 與').repeats.map(item => item.term), ['与', '與']);
});

test('readability thresholds, line numbers, UTF-16 positions and bounded details', () => {
  const han = '𠀀';
  const english = n => 'word '.repeat(n).trimEnd();
  const first = han.repeat(40) + '。';
  const long = han.repeat(41) + '？！';
  const source = first + '\n「' + long + '\n' + english(30) + '. ' + english(31) + '.';
  const { readability } = read(source, defaults, null);
  assert.equal(readability.longParagraphCount, 0);
  assert.equal(readability.longSentenceCount, 2);
  assert.deepEqual(readability.longSentences[0], {
    number: 2, startLine: 2, start: first.length + 2, end: first.length + 2 + long.length,
    hanCharacters: 41, englishWords: 0,
  });
  assert.equal(readability.longSentences[1].number, 4);
  assert.equal(readability.longSentences[1].startLine, 3);
  assert.equal(source.slice(readability.longSentences[1].start, readability.longSentences[1].end), english(31) + '.');
  const blocks = [han.repeat(160), han.repeat(161), english(120), english(121)];
  const paragraphs = read(blocks.join('\n\n'), defaults, null).readability.longParagraphs;
  assert.deepEqual(paragraphs.map(({ number, startLine }) => [number, startLine]), [[2, 3], [4, 7]]);
  const many = read(Array.from({ length: 12 }, () => '“' + han.repeat(161) + '。”').join('\n\n'), defaults, null);
  for (const kind of ['Sentence', 'Paragraph']) {
    assert.equal(many.readability['long' + kind + 'Count'], 12);
    assert.deepEqual(many.readability['long' + kind + 's'].map(p => p.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }
});

test('raw UTF-16 length and integer speed endpoints', () => {
  assert.equal(read('😀'.repeat(MAX_TEXT_LENGTH / 2)).counts.characters, 25_000);
  assert.deepEqual(analyzeText('\r\n'.repeat(MAX_TEXT_LENGTH / 2) + 'a'), { ok: false, error: 'text-too-long' });
  for (const [key, max] of [['hanPerMinute', 1200], ['englishWordsPerMinute', 600]]) {
    for (const value of [60, max]) {
      assert.equal(read('Hello', { ...defaults, [key]: value }).readingSeconds, 1);
      assert.equal(parseReadingSpeed(key, ' \u0085 0' + value + ' \t'), value);
    }
    for (const value of [0, -60, 59, 60.5, max + 1, NaN, Infinity, '60']) {
      assert.deepEqual(analyzeText('a', { ...defaults, [key]: value }), { ok: false, error: 'invalid-speed' });
    }
    for (const value of ['', '0', '-60', '6e1', '60.0', '60.5', '６０', String(max + 1)]) {
      assert.equal(parseReadingSpeed(key, value), null);
    }
  }
});

test('local segmentation can be absent and chunks stay at or below 1024 code points', () => {
  const source = '甲 甲 Echo echo! ' + '文'.repeat(41) + '。';
  const normal = read(source);
  const fallback = read(source, defaults, null);
  assert.equal(fallback.hanSegmentation, 'unavailable');
  assert.deepEqual(fallback.repeats, normal.repeats.filter(item => item.kind === 'latin'));
  for (const key of ['counts', 'readingSeconds', 'readability']) assert.deepEqual(fallback[key], normal[key]);
  const chunks = [];
  const segmenter = { segment(chunk) { chunks.push(chunk); return []; } };
  assert.equal(read('𠀀'.repeat(2200), defaults, segmenter).counts.hanCharacters, 2200);
  assert.deepEqual(chunks.map(chunk => [...chunk].length), [1024, 1024, 152]);
});

test('export has versioned metadata and omits source and offsets', () => {
  const report = textStatsReport(read(TEXT_STATS_SAMPLE), defaults);
  assert.deepEqual(report, {
    schemaVersion: 1, counts: read(TEXT_STATS_SAMPLE).counts,
    reading: { hanPerMinute: 300, englishWordsPerMinute: 200, seconds: 2 },
    excludeStopwords: false, repeats: { hanSegmentation: 'available', items: [{ kind: 'latin', term: 'Hello', count: 2 }] },
    readability: { longSentenceCount: 0, longParagraphCount: 0, longSentences: [], longParagraphs: [] },
    unclosedFence: false,
  });
  const long = textStatsReport(read('文'.repeat(161), defaults, null), defaults);
  assert.deepEqual(long.readability.longSentences, [{ number: 1, startLine: 1, hanCharacters: 161, englishWords: 0 }]);
  assert.deepEqual(long.readability.longParagraphs, long.readability.longSentences);
});

test('plain text report uses the chosen locale without the draft or passage excerpts', async () => {
  const { textStatsCopy } = await import('../../src/lib/text-stats-i18n.ts');
  const { plainTextReport, readingDuration, statsSummary } = await import('../../src/lib/text-stats-report.ts');
  const source = TEXT_STATS_SAMPLE + '\n\n' + '山'.repeat(161) + '\n\n```text\nprivate';
  const result = read(source, defaults, null);
  for (const [lang, labels] of Object.entries(textStatsCopy)) {
    assert.equal(typeof labels.readingCoverage, 'string', `${lang} readingCoverage must be a string`);
    assert.ok(labels.readingCoverage.trim().length > 0, `${lang} readingCoverage must be non-empty`);
    const report = plainTextReport(lang, labels, result, defaults);
    assert.ok(report.includes(labels.statistics));
    assert.ok(report.includes(labels.readingTime + ': ' + readingDuration(lang, result.readingSeconds)));
    assert.ok(report.includes('Hello × 2'));
    assert.ok(report.includes(labels.hanSegmentationUnavailable));
    assert.ok(report.includes(labels.unclosedFence));
    assert.ok(report.includes(labels.longParagraphs + ': 1'));
    assert.ok(!report.includes(TEXT_STATS_SAMPLE) && !report.includes('private') && !report.includes('山'.repeat(161)));
    assert.match(statsSummary(labels, result.counts), /^[0-9]+ [^·]+ · [0-9]+ [^·]+ · [0-9]+ [^·]+$/u);
  }
});
