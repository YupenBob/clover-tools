const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const invalidCharacter = /[^0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]/;
const maxRandom = (1n << 80n) - 1n;

export const MAX_TIMESTAMP = 2 ** 48 - 1;
export const MAX_ULIDS = 100;
export const MAX_INPUT_LENGTH = 8192;
export const DEFAULT_COUNT = 10;
export const SORT_SAMPLE = [
  '00000000020000000000000000',
  '0000000001000000000000000B',
  '0000000001000000000000000A',
  '0000000001000000000000000a',
].join('\n');

export interface UlidRecord {
  line: number;
  id: string;
  timestampMs: number;
  time: string;
  randomness: string;
}

export type LineErrorCode = 'length' | 'characters' | 'timestampOverflow';
export type BatchErrorCode = 'emptyInput' | 'inputTooLong' | 'tooManyLines' | 'count' | 'timestamp' | 'seed' | 'randomOverflow';

export type UlidError = { code: BatchErrorCode } | { code: LineErrorCode; line: number };

export interface SortReport {
  status: 'single' | 'strictAscending' | 'ascendingWithDuplicates' | 'inversions';
  lexicalDrops: { line: number; previous: number }[];
  timeRegressions: { line: number; previous: number }[];
  duplicates: { line: number; first: number }[];
}

type Batch = { ok: true; records: UlidRecord[]; report: SortReport };
export type UlidResult = Batch | { ok: false; errors: UlidError[] };

const trimAscii = (text: string) => text.replace(/^[ \t]+|[ \t]+$/g, '');
const decimal = /^(?:0|[1-9][0-9]*)(?![\s\S])/;
const isCount = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_ULIDS;
export const isUlidTimestamp = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_TIMESTAMP;

function parseDecimal(text: string): number {
  const value = trimAscii(text);
  return decimal.test(value) ? Number(value) : NaN;
}

export function parseCount(text: string): number | undefined {
  const value = parseDecimal(text);
  return isCount(value) ? value : undefined;
}

export function parseTimestamp(text: string): number | undefined {
  const value = parseDecimal(text);
  return isUlidTimestamp(value) ? value : undefined;
}

function encode(value: bigint, width: number): string {
  let encoded = '';
  for (let index = 0; index < width; index++) {
    encoded = alphabet[Number(value & 31n)] + encoded;
    value >>= 5n;
  }
  return encoded;
}

function failure(code: BatchErrorCode): UlidResult {
  return { ok: false, errors: [{ code }] };
}

function batch(records: UlidRecord[]): Batch {
  const lexicalDrops: SortReport['lexicalDrops'] = [];
  const timeRegressions: SortReport['timeRegressions'] = [];
  const duplicates: SortReport['duplicates'] = [];
  const firstLines = new Map<string, number>();
  for (const [index, record] of records.entries()) {
    const previous = records[index - 1];
    if (previous && previous.id > record.id) lexicalDrops.push({ line: record.line, previous: previous.line });
    if (previous && previous.timestampMs > record.timestampMs) timeRegressions.push({ line: record.line, previous: previous.line });
    const first = firstLines.get(record.id);
    if (first === undefined) firstLines.set(record.id, record.line);
    else duplicates.push({ line: record.line, first });
  }
  const status = records.length === 1 ? 'single'
    : lexicalDrops.length ? 'inversions'
    : duplicates.length ? 'ascendingWithDuplicates'
    : 'strictAscending';
  return { ok: true, records, report: { status, lexicalDrops, timeRegressions, duplicates } };
}

export function generateUlids(timestampMs: number, count: number, seed: Uint8Array): UlidResult {
  if (!isCount(count)) return failure('count');
  if (!isUlidTimestamp(timestampMs)) return failure('timestamp');
  if (seed.length !== 10) return failure('seed');

  let initial = 0n;
  for (const byte of seed) initial = (initial << 8n) | BigInt(byte);
  if (initial + BigInt(count - 1) > maxRandom) return failure('randomOverflow');

  const time = encode(BigInt(timestampMs), 10);
  const records = Array.from({ length: count }, (_, index) => {
    const randomness = encode(initial + BigInt(index), 16);
    return { line: index + 1, id: time + randomness, timestampMs, time, randomness };
  });
  return batch(records);
}

export function parseUlids(text: string): UlidResult {
  if (text.length > MAX_INPUT_LENGTH) return failure('inputTooLong');
  const lines = text.split(/\r\n|\n|\r/).map((raw, index) => ({ value: trimAscii(raw), line: index + 1 }))
    .filter(({ value }) => value.length > 0);
  if (!lines.length) return failure('emptyInput');
  if (lines.length > MAX_ULIDS) return failure('tooManyLines');

  const errors: UlidError[] = [];
  const records: UlidRecord[] = [];
  for (const { value, line } of lines) {
    // Test the original ASCII input before uppercasing, which can fold Unicode characters.
    if (value.length !== 26) errors.push({ code: 'length', line });
    else if (invalidCharacter.test(value)) errors.push({ code: 'characters', line });
    else if (value[0] > '7') errors.push({ code: 'timestampOverflow', line });
    else {
      const id = value.toUpperCase();
      const time = id.slice(0, 10);
      let timestampMs = 0;
      for (const character of time) timestampMs = timestampMs * 32 + alphabet.indexOf(character);
      records.push({ line, id, timestampMs, time, randomness: id.slice(10) });
    }
  }
  return errors.length ? { ok: false, errors } : batch(records);
}

export function sortUlids(records: readonly UlidRecord[]): UlidRecord[] {
  return [...records].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : left.line - right.line);
}

export const utcIso = (record: UlidRecord) => new Date(record.timestampMs).toISOString();

export function serializeUlids(records: readonly UlidRecord[], format: 'txt' | 'csv'): string {
  if (format === 'txt') return records.map(({ id }) => id).join('\n');
  const header = 'ulid,timestamp_ms,utc_iso,randomness\r\n';
  return header + records.map(record =>
    [record.id, record.timestampMs, utcIso(record), record.randomness].join(',') + '\r\n',
  ).join('');
}
