import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LOCALES, localizedPath } from '../../config/routes.mjs';
import {
  entries, fixedDate, formatResponse, formatStatus, headers, lookupStatus, methods,
  parseFragment, parseQuery, retryDate, searchCatalog, statuses, statusCategory,
} from '../../src/lib/http-status.ts';
import { httpStatusLocale } from '../../src/lib/http-status-i18n.ts';

const contract = JSON.parse(readFileSync(new URL('../../data/tool-presentation/http-status.json', import.meta.url)));
const consecutive = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const expectedCodes = [
  ...consecutive(100, 103), ...consecutive(200, 208), 226, ...consecutive(300, 308),
  ...consecutive(400, 418), ...consecutive(421, 426), 428, 429, 431, 451, ...consecutive(500, 508), 510, 511,
];

const search = (catalog, query, category = 'all', lang = 'en') =>
  searchCatalog(catalog, query, category, httpStatusLocale(lang)[catalog]);
const codes = result => result.entries.map(entry => entry.code);
const names = result => result.entries.map(entry => entry.name);
const status = code => {
  const result = lookupStatus(code);
  assert.equal(result.kind, 'found');
  return result.entry;
};

test('the first-edition registry has 63 sorted statuses and complete bidirectional references', () => {
  assert.equal(statuses.length, 63);
  assert.deepEqual(statuses.map(entry => entry.code), expectedCodes);
  assert.equal(methods.length, 9);
  assert.equal(headers.length, 25);
  for (const code of [306, 402, 418]) assert.equal(status(code).registration, 'reserved');
  for (const code of [102, 305, 510]) assert.equal(status(code).registration, 'historical');
  assert.deepEqual(codes(search('status', 'teapot')), [418]);
  const summary = new RegExp(contract.primary.slots[0].format.pattern, 'u');
  for (const entry of statuses) {
    assert.match(formatStatus(entry), summary);
    assert.match(entry.source, /^https:\/\/www\.rfc-editor\.org\/rfc\//);
    for (const name of entry.methods) assert.ok(methods.find(method => method.name === name)?.codes.includes(entry.code));
    for (const name of entry.headers) assert.ok(headers.find(header => header.name === name)?.codes.includes(entry.code));
  }
  for (const method of methods) {
    assert.ok(method.codes.length > 0);
    assert.ok(method.codes.every(code => status(code).methods.includes(method.name)));
  }
  for (const header of headers) {
    assert.ok(header.codes.length > 0);
    assert.ok(header.codes.every(code => status(code).headers.includes(header.name)));
  }
});

test('classification and prefix search intersect with the selected class', () => {
  for (const bucket of [1, 2, 3, 4, 5]) assert.equal(statusCategory(bucket * 100), `${bucket}xx`);
  assert.equal(statusCategory(599), '5xx');
  for (const code of [99, 600, NaN, Infinity, 404.3, '404']) assert.equal(statusCategory(code), undefined);
  assert.deepEqual(codes(search('status', '404', '5xx')), []);
  assert.deepEqual(codes(search('status', '50')), consecutive(500, 508));
  assert.deepEqual(codes(search('status', '5', '4xx')), []);
  assert.deepEqual(codes(search('status', 'not 404 found')), [404]);
  assert.deepEqual(codes(search('status', '4 not found')), [404]);
  assert.deepEqual(codes(search('status', '405 not found')), []);
});

test('normalizes width, letter case and Unicode search while preserving localized keywords', () => {
  for (const query of ['４０４', '＃４０４', '#404', 'Not Found', ' NOT　 Found ']) {
    assert.deepEqual(codes(search('status', query)), [404]);
  }
  for (const [lang, query] of Object.entries({
    zh: '页面不存在', tw: '頁面不存在', en: 'broken link', ko: '경로 오류', ja: 'リンク切れ',
  })) assert.deepEqual(codes(search('status', query, 'all', lang)), [404], lang);
  assert.deepEqual(codes(search('status', '찾을 수 없음', 'all', 'ko')), [404]);
});

test('empty queries list a class and input limits use raw UTF-16 length', () => {
  assert.deepEqual(codes(search('status', ' 　', '1xx')), [100, 101, 102, 103]);
  assert.deepEqual(search('status', ' '.repeat(120), '2xx').entries.map(entry => entry.code), [...consecutive(200, 208), 226]);
  assert.deepEqual(parseQuery('status', '𐐀'.repeat(60)).kind, 'text');
  for (const raw of [' '.repeat(121), '𐐀'.repeat(61)]) {
    assert.deepEqual(parseQuery('status', raw), { kind: 'error', error: 'queryTooLong' });
  }
  for (const raw of ['0404', '404.0', '4e2', '-404', '+404', '<404>', '4\t04', '404\n', '404\u007f', '#50', 'bad--request']) {
    assert.deepEqual(search('status', raw), { kind: 'error', error: 'invalidQuery' }, JSON.stringify(raw));
  }
  for (const raw of ['099', '600', '6']) assert.deepEqual(search('status', raw), { kind: 'error', error: 'codeRange' });
});

test('exact lookup and raw fragment parsing distinguish unsupported, invalid and anchor input', () => {
  assert.equal(lookupStatus(404).entry.name, 'Not Found');
  assert.deepEqual(lookupStatus(599), { kind: 'unknown', code: 599 });
  for (const code of [NaN, Infinity, -1, 99, 600, 404.1, '404']) assert.equal(lookupStatus(code).kind, 'invalid');
  assert.deepEqual(search('status', '499'), { kind: 'error', error: 'unknownCode' });
  assert.equal(parseFragment('#404').entry.code, 404);
  assert.deepEqual(parseFragment('#499'), { kind: 'unknown', code: 499 });
  for (const fragment of ['#600', '#099', '#abc', '#%ZZ', '#%34%30%34', '#４０４', '#404\n', '#', '404']) {
    assert.equal(parseFragment(fragment).kind, 'invalid', JSON.stringify(fragment));
  }
  assert.deepEqual(parseFragment(''), { kind: 'default' });
  assert.deepEqual(parseFragment('#hsStatic'), { kind: 'anchor', id: 'hsStatic' });
  assert.deepEqual(parseFragment('#hsReference'), { kind: 'anchor', id: 'hsReference' });
});

test('method and header results prefer exact names, sort stably and expose protocol properties', () => {
  assert.deepEqual(names(search('method', 'patch')), ['PATCH']);
  assert.deepEqual(names(search('header', 'eTAG')), ['ETag']);
  assert.deepEqual(names(search('header', 'accept')), ['Accept', 'Accept-Patch']);
  assert.deepEqual(names(search('header', 'if-none-match')), ['If-None-Match']);
  assert.deepEqual(names(search('header', '재시도 대기', 'all', 'ko')), ['Retry-After']);
  for (const [name, safe, idempotent] of [['GET', true, true], ['PATCH', false, false], ['POST', false, false], ['DELETE', false, true]]) {
    const match = methods.find(method => method.name === name);
    assert.deepEqual([match.safe, match.idempotent], [safe, idempotent]);
  }
  assert.ok(status(304).headers.includes('ETag'));
  const match = headers.find(header => header.name === 'ETag');
  assert.ok(match.codes.includes(304));
  assert.equal(match.direction, 'response');
  assert.equal(headers.find(header => header.name === 'If-None-Match').direction, 'request');
});

test('cache classification and retry flags distinguish entries with different rules', () => {
  assert.deepEqual(statuses.filter(entry => entry.cache === 'heuristic').map(entry => entry.code),
    [200, 203, 204, 206, 300, 301, 308, 404, 405, 410, 414, 451, 501]);
  assert.deepEqual(statuses.filter(entry => entry.cache === 'forbidden').map(entry => entry.code), [428, 429, 431, 511]);
  assert.equal(status(304).cache, 'update');
  assert.equal(status(425).retry, 'earlyData');
  for (const code of [429, 503]) assert.equal(status(code).retry, 'wait');
  for (const code of [301, 302]) assert.equal(status(code).retry, 'redirectPost');
  for (const code of [307, 308]) assert.equal(status(code).retry, 'redirectPreserve');
});

test('response snippets are LF text with valid byte lengths and relevant HTTP fields', () => {
  for (const entry of statuses) {
    const snippet = formatResponse(entry);
    if (entry.registration !== 'current') {
      assert.equal(snippet, undefined);
      continue;
    }
    assert.equal(snippet, entry.example);
    assert.doesNotMatch(snippet, /\r/);
    const [head, body] = snippet.split('\n\n');
    assert.ok(head.startsWith(`HTTP/1.1 ${entry.code === 208 ? 207 : entry.code} `));
    const length = head.match(/\nContent-Length: ([0-9]+)/)?.[1];
    if (length !== undefined) assert.equal(Number(length), Buffer.byteLength(body));
    if (entry.code < 200 || [204, 205, 304].includes(entry.code)) assert.equal(body, '');
    if (entry.code < 200 || [204, 304].includes(entry.code)) assert.equal(length, undefined);
  }
  const partial = formatResponse(status(206));
  assert.match(partial, /\nContent-Range: bytes 0-4\/20\nContent-Length: 5\n/);
  assert.match(partial, /\n\nHello$/);
  assert.match(formatResponse(status(208)), /<status>HTTP\/1\.1 208 Already Reported<\/status>/);
  assert.match(formatResponse(status(401)), /\nWWW-Authenticate: Bearer realm=/);
  assert.match(formatResponse(status(405)), /\nAllow: GET, HEAD\n/);
  assert.match(formatResponse(status(429)), /\nRetry-After: 120\n/);
  assert.ok(formatResponse(status(503)).includes(`Date: ${fixedDate}\nRetry-After: ${retryDate}`));
  assert.equal(new Date(fixedDate).toUTCString(), fixedDate);
  assert.equal(new Date(retryDate).toUTCString(), retryDate);
});

test('all five locales have the full semantic payload with stable protocol values', () => {
  const zh = httpStatusLocale('zh');
  const keys = Object.keys(zh.copy).sort();
  const pattern = new RegExp(contract.primary.slots[0].format.pattern, 'u');
  for (const lang of Object.keys(LOCALES)) {
    const locale = httpStatusLocale(lang);
    assert.deepEqual(Object.keys(locale.copy).sort(), keys);
    assert.match(locale.copy.noSelection, pattern);
    for (const key of contract.i18n.requiredKeys) assert.ok(locale.copy[key]?.length > 0, `${lang}: ${key}`);
    for (const catalog of ['status', 'method', 'header']) {
      const ids = entries[catalog].map(entry => String('code' in entry ? entry.code : entry.name)).sort();
      assert.deepEqual(Object.keys(locale[catalog]).sort(), ids);
      for (const id of ids) {
        const row = locale[catalog][id];
        for (const [key, value] of Object.entries(row)) {
          if (key === 'aliases') assert.ok(Array.isArray(value));
          else {
            assert.ok(value.trim().length > 0);
            if (key !== 'label' && ['en', 'ko', 'ja'].includes(lang)) assert.notEqual(value, zh[catalog][id][key]);
          }
        }
      }
    }
    assert.match(locale.header.ETag.description, /If-None-Match/);
    assert.match(locale.header['If-None-Match'].description, /ETag/);
  }
  const tw = httpStatusLocale('tw');
  assert.equal(tw.copy.noSelection, '未選取狀態碼');
  assert.equal(tw.copy.header, '標頭欄位');
  assert.equal(tw.copy.cache, '快取');
  assert.match(tw.status[304].scenario, /If-None-Match/);
  assert.match(tw.status[208].advice, /DAV:resource-id/);
  assert.deepEqual(headers.find(row => row.name === 'Retry-After').values, ['120', retryDate]);
});

test('the route manifest and each site search index contain the localized registered tool', () => {
  const read = path => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url)));
  const registered = read('data/i18n-tool-pages.json').tools['http-status'];
  assert.deepEqual(registered, { category: 'dev', langs: ['zh', 'tw', 'en', 'ko', 'ja'] });
  for (const [lang, locale] of Object.entries(LOCALES)) {
    const index = read(`public${locale.prefix}/search-index.json`);
    const matches = index.filter(row => row.slug === 'http-status');
    assert.equal(matches.length, 1);
    assert.ok(matches[0].built);
    assert.ok(matches[0].aliases.length >= 4);
    const path = localizedPath('/tools/dev/http-status/', lang);
    assert.match(readFileSync(new URL(`../../src/pages${path.slice(0, -1)}.astro`, import.meta.url), 'utf8'), /workspace="inspector"/);
  }
});
