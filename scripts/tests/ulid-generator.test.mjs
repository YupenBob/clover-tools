import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_TIMESTAMP, MAX_ULIDS, MAX_INPUT_LENGTH, SORT_SAMPLE, generateUlids,
  parseCount, parseTimestamp, parseUlids, serializeUlids, sortUlids, utcIso,
} from '../../src/lib/ulid-generator.ts';

const zero = '00000000000000000000000000';
const max = '7ZZZZZZZZZZZZZZZZZZZZZZZZZ';
const seed = () => new Uint8Array(10);
const success = result => {
  assert.equal(result.ok, true);
  return result;
};
const errors = result => {
  assert.equal(result.ok, false);
  assert.equal('records' in result, false, 'no partial batch');
  return result.errors;
};

test('decodes the canonical vector and mixed case', () => {
  const batch = success(parseUlids('\t 01arZ3nDekTsv4Rrffq69g5Fav \t\r\n\t\r' + zero));
  const [record] = batch.records;
  assert.deepEqual(record, {
    line: 1, id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', timestampMs: 1469922850259,
    time: '01ARZ3NDEK', randomness: 'TSV4RRFFQ69G5FAV',
  });
  assert.equal(utcIso(record), '2016-07-30T23:54:10.259Z');
  assert.equal(batch.records[1].line, 3);
});

test('round-trips the minimum and maximum timestamps', () => {
  const [first, last] = success(parseUlids(zero + '\n' + max)).records;
  assert.equal(first.timestampMs, 0);
  assert.equal(last.timestampMs, 281474976710655);
  assert.equal(utcIso(first), '1970-01-01T00:00:00.000Z');
  assert.equal(utcIso(last), '+010889-08-02T05:31:50.655Z');
  assert.deepEqual(success(generateUlids(0, 1, seed())).records, [first]);
  assert.equal(success(generateUlids(MAX_TIMESTAMP, 1, seed().fill(255))).records[0].id, max);
  assert.equal(success(parseUlids(max)).report.status, 'single');
});

test('rejects malformed and overflowing identifiers by line', () => {
  const withLast = char => zero.slice(1) + char;
  const input = [
    '', zero.slice(1), zero + '0', '\t ', ...['I', 'L', 'O', 'U', 'ｚ', '０', '-', ',', 'ſ', '\u2028', 'i'].map(withLast),
    zero.slice(0, 10) + ' ' + zero.slice(11), '8' + zero.slice(1), 'z' + zero.slice(1), zero,
  ].join('\r\n');
  assert.deepEqual(errors(parseUlids(input)), [
    { code: 'length', line: 2 }, { code: 'length', line: 3 },
    ...Array.from({ length: 12 }, (_, i) => ({ code: 'characters', line: 5 + i })),
    { code: 'timestampOverflow', line: 17 }, { code: 'timestampOverflow', line: 18 },
  ]);
});

test('enforces input and batch limits', () => {
  assert.deepEqual(errors(parseUlids(' \t\n\r')), [{ code: 'emptyInput' }]);
  assert.deepEqual(errors(parseUlids('😺'.repeat(4096) + ' ')), [{ code: 'inputTooLong' }]);
  assert.equal(success(parseUlids(' '.repeat(MAX_INPUT_LENGTH - zero.length) + zero)).records.length, 1);
  const lines = Array(MAX_ULIDS + 1).fill(zero);
  assert.deepEqual(errors(parseUlids(lines.join('\n'))), [{ code: 'tooManyLines' }]);
  assert.equal(success(parseUlids(lines.slice(1).join('\n\n'))).records.length, 100);
  for (const value of ['', '0', '101', '1.0', '+1', '-1', '1e1', '01', '١', '1\n', '\u00a01']) {
    assert.equal(parseCount(value), undefined, JSON.stringify(value));
  }
  for (const value of ['', '-1', '281474976710656', '00', '0.0', '+1', '1e2', '０', '0\u2028']) {
    assert.equal(parseTimestamp(value), undefined, JSON.stringify(value));
  }
  assert.equal(parseCount(' \t1\t '), 1);
  assert.equal(parseCount('100'), 100);
  assert.equal(parseTimestamp(' \t0\t '), 0);
  assert.equal(parseTimestamp('281474976710655'), MAX_TIMESTAMP);
  assert.deepEqual(errors(generateUlids(0, 101, seed())), [{ code: 'count' }]);
  assert.deepEqual(errors(generateUlids(MAX_TIMESTAMP + 1, 1, seed())), [{ code: 'timestamp' }]);
  assert.deepEqual(errors(generateUlids(0, 1, new Uint8Array(9))), [{ code: 'seed' }]);
});

test('generates a strictly ascending hundred-row batch', () => {
  const { records, report } = success(generateUlids(0, 100, seed()));
  const reparsed = success(parseUlids(serializeUlids(records, 'txt')));
  assert.deepEqual(reparsed.records, records);
  assert.equal(new Set(records.map(({ id }) => id)).size, 100);
  assert.equal(report.status, 'strictAscending');
  for (const [index, { id, time, timestampMs }] of records.entries()) {
    assert.match(id, /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    assert.equal(time, '0000000000');
    assert.equal(timestampMs, 0);
    if (index) assert.ok(id > records[index - 1].id);
  }
});

test('carries across suffix bytes without wrapping', () => {
  const bytes = seed();
  bytes[9] = 30;
  assert.deepEqual(success(generateUlids(1, 3, bytes)).records.map(r => r.randomness.slice(-2)), ['0Y', '0Z', '10']);
  bytes[8] = 0xff;
  bytes[9] = 0xff;
  assert.deepEqual(success(generateUlids(1, 2, bytes)).records.map(r => r.randomness.slice(-4)), ['1ZZZ', '2000']);
  bytes.fill(0xff);
  assert.deepEqual(errors(generateUlids(1, 2, bytes)), [{ code: 'randomOverflow' }]);
  bytes[9] = 0xfe;
  assert.deepEqual(success(generateUlids(1, 2, bytes)).records.map(r => r.randomness), ['ZZZZZZZZZZZZZZZY', 'ZZZZZZZZZZZZZZZZ']);
  assert.equal(bytes[9], 0xfe);
});

test('separates time regressions, lexical inversions and duplicates', () => {
  const { records, report } = success(parseUlids(SORT_SAMPLE));
  assert.deepEqual(report, {
    status: 'inversions',
    lexicalDrops: [{ line: 2, previous: 1 }, { line: 3, previous: 2 }],
    timeRegressions: [{ line: 2, previous: 1 }],
    duplicates: [{ line: 4, first: 3 }],
  });
  assert.deepEqual(sortUlids(records).map(r => r.line), [3, 4, 2, 1]);
  assert.deepEqual(records.map(r => r.line), [1, 2, 3, 4]);
  assert.equal(success(parseUlids(zero + '\n\n' + zero)).report.status, 'ascendingWithDuplicates');
  assert.deepEqual(success(parseUlids(zero + '\n\n' + zero)).report.duplicates, [{ line: 3, first: 1 }]);
});

test('serializes the selected row order exactly', () => {
  const { records } = success(parseUlids(SORT_SAMPLE + '\n' + max.toLowerCase()));
  const sorted = sortUlids(records);
  const ids = [
    '0000000001000000000000000A', '0000000001000000000000000A',
    '0000000001000000000000000B', '00000000020000000000000000', max,
  ];
  assert.equal(serializeUlids(sorted, 'txt'), ids.join('\n'));
  assert.equal(serializeUlids(sorted, 'csv'), [
    'ulid,timestamp_ms,utc_iso,randomness',
    ids[0] + ',1,1970-01-01T00:00:00.001Z,000000000000000A',
    ids[1] + ',1,1970-01-01T00:00:00.001Z,000000000000000A',
    ids[2] + ',1,1970-01-01T00:00:00.001Z,000000000000000B',
    ids[3] + ',2,1970-01-01T00:00:00.002Z,0000000000000000',
    ids[4] + ',281474976710655,+010889-08-02T05:31:50.655Z,ZZZZZZZZZZZZZZZZ',
    '',
  ].join('\r\n'));
});
