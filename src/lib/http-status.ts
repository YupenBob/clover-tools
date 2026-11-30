export type Category = '1xx' | '2xx' | '3xx' | '4xx' | '5xx';
export type Catalog = 'status' | 'method' | 'header';
export type Registration = 'current' | 'reserved' | 'historical';
export type Cache = 'heuristic' | 'explicit' | 'forbidden' | 'update' | 'inapplicable';
export type Retry = 'none' | 'correct' | 'temporary' | 'conditional' | 'wait' | 'earlyData' | 'redirectPost' | 'redirectPreserve';

export const categories = ['1xx', '2xx', '3xx', '4xx', '5xx'] as const;
export const catalogs = ['status', 'method', 'header'] as const;
export const fixedDate = 'Tue, 01 Dec 2026 10:00:00 GMT';
export const retryDate = 'Tue, 01 Dec 2026 10:02:00 GMT';

const rfc = (number: number, section: string) => `https://www.rfc-editor.org/rfc/rfc${number}.html#section-${section}`;
const semantics = (section: string) => rfc(9110, section);
const rate = (section: string) => rfc(6585, section);

const methodDefinitions = {
  CONNECT: [false, false, semantics('9.3.6')],
  DELETE: [false, true, semantics('9.3.5')],
  GET: [true, true, semantics('9.3.1')],
  HEAD: [true, true, semantics('9.3.2')],
  OPTIONS: [true, true, semantics('9.3.7')],
  PATCH: [false, false, rfc(5789, '2')],
  POST: [false, false, semantics('9.3.3')],
  PUT: [false, true, semantics('9.3.4')],
  TRACE: [true, true, semantics('9.3.8')],
} as const;
export type Method = keyof typeof methodDefinitions;

type Direction = 'request' | 'response' | 'both';
const headerDefinitions = {
  Accept: ['request', ['application/json'], semantics('12.5.1')],
  'Accept-Patch': ['response', ['application/merge-patch+json'], rfc(5789, '3.1')],
  Allow: ['response', ['GET, HEAD'], semantics('10.2.1')],
  Authorization: ['request', ['Bearer example-token'], semantics('11.6.2')],
  'Cache-Control': ['both', ['max-age=60', 'no-cache', 'no-store'], rfc(9111, '5.2')],
  Connection: ['both', ['Upgrade'], semantics('7.6.1')],
  'Content-Encoding': ['both', ['gzip'], semantics('8.4')],
  'Content-Length': ['both', ['5'], semantics('8.6')],
  'Content-Range': ['both', ['bytes 0-4/20', 'bytes */20'], semantics('14.4')],
  'Content-Type': ['both', ['text/plain; charset=utf-8'], semantics('8.3')],
  Date: ['both', [fixedDate], semantics('6.6.1')],
  ETag: ['response', ['"v3"', 'W/"v3"'], semantics('8.8.3')],
  Host: ['request', ['example.com'], semantics('7.2')],
  'If-Match': ['request', ['"v3"'], semantics('13.1.1')],
  'If-Modified-Since': ['request', [fixedDate], semantics('13.1.3')],
  'If-None-Match': ['request', ['"v3"'], semantics('13.1.2')],
  'Last-Modified': ['response', [fixedDate], semantics('8.8.2')],
  Link: ['both', ['</assets/site.css>; rel=preload; as=style'], rfc(8288, '3')],
  Location: ['response', ['/notes/42'], semantics('10.2.2')],
  'Proxy-Authenticate': ['response', ['Basic realm="Example proxy"'], semantics('11.7.1')],
  Range: ['request', ['bytes=0-4'], semantics('14.2')],
  'Retry-After': ['response', ['120', retryDate], semantics('10.2.3')],
  Upgrade: ['both', ['websocket'], semantics('7.8')],
  Vary: ['response', ['Accept'], semantics('12.5.5')],
  'WWW-Authenticate': ['response', ['Bearer realm="example"'], semantics('11.6.1')],
} satisfies Record<string, [Direction, string[], string]>;
export type Header = keyof typeof headerDefinitions;

export interface StatusEntry {
  code: number;
  name: string;
  registration: Registration;
  aliases: readonly string[];
  cache: Cache;
  retry: Retry;
  source: string;
  methods: readonly Method[];
  headers: readonly Header[];
  example?: string;
}

const heuristic = new Set([200, 203, 204, 206, 300, 301, 308, 404, 405, 410, 414, 451, 501]);
const forbidden = new Set([428, 429, 431, 511]);

/** Examples are HTTP/1.1 teaching fragments displayed and copied with LF. */
function response(code: number, name: string, headers: string[], body?: string): string {
  const head = [`HTTP/1.1 ${code} ${name}`, ...headers];
  if (body !== undefined && !headers.some(line => line.startsWith('Content-Length:'))) {
    head.push(`Content-Length: ${new TextEncoder().encode(body).length}`);
  }
  return `${head.join('\n')}\n\n${body ?? ''}`;
}

function status(
  code: number, name: string, source: string, retry: Retry,
  methods: Method[], headers: Header[], example: string[] | Registration,
  body?: string, aliases: string[] = [],
): StatusEntry {
  const registration = Array.isArray(example) ? 'current' : example;
  let cache: Cache = 'explicit';
  if (registration !== 'current' || code < 200 || code === 208) cache = 'inapplicable';
  else if (code === 304) cache = 'update';
  else if (heuristic.has(code)) cache = 'heuristic';
  else if (forbidden.has(code)) cache = 'forbidden';
  return {
    code, name, registration, aliases, cache, retry, source, methods, headers,
    example: Array.isArray(example) ? response(code === 208 ? 207 : code, code === 208 ? 'Multi-Status' : name, example, body) : undefined,
  };
}

export const statuses: readonly StatusEntry[] = [
  status(100, 'Continue', semantics('15.2.1'), 'conditional', ['POST', 'PUT'], ['Content-Length'], []),
  status(101, 'Switching Protocols', semantics('15.2.2'), 'conditional', ['GET'], ['Connection', 'Upgrade'], ['Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=']),
  status(102, 'Processing', rfc(2518, '10.1'), 'conditional', [], [], 'historical'),
  status(103, 'Early Hints', rfc(8297, '2'), 'conditional', ['GET'], ['Link'], ['Link: </assets/site.css>; rel=preload; as=style']),
  status(200, 'OK', semantics('15.3.1'), 'none', ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS', 'CONNECT', 'TRACE'], ['Content-Type', 'Content-Length', 'Cache-Control', 'Vary', 'Date', 'ETag', 'Last-Modified'], ['Content-Type: text/plain; charset=utf-8', `Date: ${fixedDate}`, 'Cache-Control: max-age=60'], 'Ready'),
  status(201, 'Created', semantics('15.3.2'), 'none', ['POST', 'PUT'], ['Location', 'ETag'], ['Location: /notes/42', 'ETag: "v1"', 'Content-Length: 0']),
  status(202, 'Accepted', semantics('15.3.3'), 'conditional', ['POST', 'DELETE'], ['Content-Type'], ['Content-Type: application/json'], '{"status":"queued","monitor":"/jobs/42"}'),
  status(203, 'Non-Authoritative Information', semantics('15.3.4'), 'none', ['GET'], ['Cache-Control'], ['Content-Type: text/plain', 'Via: 1.1 edge.example.com'], 'Transformed by proxy'),
  status(204, 'No Content', semantics('15.3.5'), 'none', ['DELETE', 'PUT', 'PATCH', 'OPTIONS'], ['ETag', 'Accept-Patch'], ['ETag: "v4"']),
  status(205, 'Reset Content', semantics('15.3.6'), 'none', ['POST'], [], ['Content-Length: 0']),
  status(206, 'Partial Content', semantics('15.3.7'), 'conditional', ['GET'], ['Range', 'Content-Range', 'Content-Length', 'ETag'], ['Content-Type: text/plain', 'Content-Range: bytes 0-4/20', 'Content-Length: 5', 'ETag: "v3"'], 'Hello'),
  status(207, 'Multi-Status', rfc(4918, '13'), 'conditional', ['DELETE'], ['Content-Type'], ['Content-Type: application/xml; charset=utf-8'], '<multistatus xmlns="DAV:"><response><href>/docs/a</href><status>HTTP/1.1 423 Locked</status></response></multistatus>'),
  status(208, 'Already Reported', rfc(5842, '7.1'), 'conditional', [], ['Content-Type'], ['Content-Type: application/xml; charset=utf-8'], '<multistatus xmlns="DAV:"><response><href>/docs/alias</href><propstat><prop><displayname>Alias</displayname></prop><status>HTTP/1.1 208 Already Reported</status></propstat></response></multistatus>'),
  status(226, 'IM Used', rfc(3229, '10.4.1'), 'conditional', ['GET'], ['ETag', 'If-None-Match', 'Content-Type'], ['IM: vcdiff', 'Delta-Base: "v2"', 'ETag: "v3"', 'Cache-Control: no-store', 'Content-Type: text/plain']),
  status(300, 'Multiple Choices', semantics('15.4.1'), 'conditional', ['GET', 'HEAD'], ['Location', 'Vary'], ['Location: /docs/en', 'Content-Type: text/plain'], 'Choose /docs/en or /docs/ja.'),
  status(301, 'Moved Permanently', semantics('15.4.2'), 'redirectPost', ['GET', 'POST'], ['Location'], ['Location: https://example.com/docs', 'Content-Length: 0']),
  status(302, 'Found', semantics('15.4.3'), 'redirectPost', ['GET', 'POST'], ['Location'], ['Location: /sign-in', 'Content-Length: 0']),
  status(303, 'See Other', semantics('15.4.4'), 'conditional', ['POST', 'GET', 'HEAD'], ['Location'], ['Location: /orders/42/receipt', 'Content-Length: 0']),
  status(304, 'Not Modified', semantics('15.4.5'), 'conditional', ['GET', 'HEAD'], ['ETag', 'If-None-Match', 'If-Modified-Since', 'Last-Modified', 'Cache-Control', 'Date', 'Vary'], [`Date: ${fixedDate}`, 'ETag: "v3"', 'Cache-Control: max-age=60']),
  status(305, 'Use Proxy', semantics('15.4.6'), 'none', [], [], 'historical'),
  status(306, '(Unused)', semantics('15.4.7'), 'none', [], [], 'reserved'),
  status(307, 'Temporary Redirect', semantics('15.4.8'), 'redirectPreserve', ['POST', 'PUT'], ['Location'], ['Location: /upload-backup', 'Content-Length: 0']),
  status(308, 'Permanent Redirect', semantics('15.4.9'), 'redirectPreserve', ['POST', 'PUT'], ['Location'], ['Location: /v2/upload', 'Content-Length: 0']),
  status(400, 'Bad Request', semantics('15.5.1'), 'correct', ['POST'], ['Content-Type', 'Content-Length', 'Host'], ['Content-Type: text/plain'], 'Invalid request framing'),
  status(401, 'Unauthorized', semantics('15.5.2'), 'correct', ['GET', 'POST'], ['Authorization', 'WWW-Authenticate'], ['WWW-Authenticate: Bearer realm="example"', 'Content-Length: 0']),
  status(402, 'Payment Required', semantics('15.5.3'), 'conditional', [], [], 'reserved'),
  status(403, 'Forbidden', semantics('15.5.4'), 'correct', ['GET', 'DELETE'], ['Authorization'], ['Content-Type: text/plain'], 'Account cannot delete this note'),
  status(404, 'Not Found', semantics('15.5.5'), 'correct', ['GET', 'HEAD', 'DELETE'], ['Cache-Control'], ['Cache-Control: max-age=60', 'Content-Type: text/plain'], 'Note not found'),
  status(405, 'Method Not Allowed', semantics('15.5.6'), 'correct', ['GET', 'HEAD', 'DELETE', 'OPTIONS'], ['Allow'], ['Allow: GET, HEAD', 'Content-Length: 0']),
  status(406, 'Not Acceptable', semantics('15.5.7'), 'correct', ['GET'], ['Accept', 'Vary'], ['Vary: Accept', 'Content-Type: text/plain'], 'Available type: application/json'),
  status(407, 'Proxy Authentication Required', semantics('15.5.8'), 'correct', ['CONNECT'], ['Proxy-Authenticate'], ['Proxy-Authenticate: Basic realm="Example proxy"', 'Content-Length: 0']),
  status(408, 'Request Timeout', semantics('15.5.9'), 'temporary', ['POST', 'PUT'], ['Connection', 'Content-Length'], ['Connection: close', 'Content-Length: 0']),
  status(409, 'Conflict', semantics('15.5.10'), 'correct', ['PUT', 'PATCH'], ['ETag'], ['Content-Type: application/json'], '{"error":"name already exists"}'),
  status(410, 'Gone', semantics('15.5.11'), 'none', ['GET'], ['Cache-Control'], ['Content-Type: text/plain'], 'This export has been permanently removed'),
  status(411, 'Length Required', semantics('15.5.12'), 'correct', ['POST', 'PUT'], ['Content-Length'], ['Content-Type: text/plain'], 'Supply a Content-Length header'),
  status(412, 'Precondition Failed', semantics('15.5.13'), 'correct', ['PUT', 'PATCH'], ['If-Match', 'If-None-Match', 'ETag'], ['Content-Type: text/plain'], 'Current revision differs from If-Match'),
  status(413, 'Content Too Large', semantics('15.5.14'), 'correct', ['POST', 'PUT'], ['Content-Length', 'Retry-After'], ['Content-Type: text/plain'], 'Upload exceeds 10 MiB', ['payload too large', 'request entity too large']),
  status(414, 'URI Too Long', semantics('15.5.15'), 'correct', ['GET'], ['Cache-Control'], ['Content-Type: text/plain'], 'Request target exceeds limit'),
  status(415, 'Unsupported Media Type', semantics('15.5.16'), 'correct', ['POST', 'PATCH'], ['Accept', 'Accept-Patch', 'Content-Type', 'Content-Encoding'], ['Accept-Patch: application/merge-patch+json', 'Content-Length: 0']),
  status(416, 'Range Not Satisfiable', semantics('15.5.17'), 'correct', ['GET'], ['Range', 'Content-Range'], ['Content-Range: bytes */20', 'Content-Length: 0'], undefined, ['requested range not satisfiable']),
  status(417, 'Expectation Failed', semantics('15.5.18'), 'conditional', ['POST', 'PUT'], [], ['Content-Length: 0']),
  status(418, '(Unused)', semantics('15.5.19'), 'none', [], [], 'reserved', undefined, ['teapot', "im a teapot"]),
  status(421, 'Misdirected Request', semantics('15.5.20'), 'conditional', ['GET', 'POST'], ['Host'], ['Content-Length: 0']),
  status(422, 'Unprocessable Content', semantics('15.5.21'), 'correct', ['POST', 'PATCH'], ['Content-Type'], ['Content-Type: application/json'], '{"error":"end date precedes start date"}', ['unprocessable entity']),
  status(423, 'Locked', rfc(4918, '11.3'), 'correct', ['PUT', 'DELETE'], ['Content-Type'], ['Content-Type: application/xml; charset=utf-8'], '<error xmlns="DAV:"><lock-token-submitted><href>/docs/a</href></lock-token-submitted></error>'),
  status(424, 'Failed Dependency', rfc(4918, '11.4'), 'correct', [], ['Content-Type'], ['Content-Type: text/plain'], 'A required operation failed'),
  status(425, 'Too Early', rfc(8470, '5.2'), 'earlyData', ['POST'], [], ['Content-Length: 0']),
  status(426, 'Upgrade Required', semantics('15.5.22'), 'conditional', ['GET'], ['Connection', 'Upgrade'], ['Connection: Upgrade', 'Upgrade: websocket', 'Content-Length: 0']),
  status(428, 'Precondition Required', rate('3'), 'correct', ['PUT', 'PATCH'], ['If-Match', 'ETag'], ['Content-Type: text/plain'], 'Use If-Match with the current ETag'),
  status(429, 'Too Many Requests', rate('4'), 'wait', ['GET', 'POST'], ['Retry-After', 'Cache-Control'], ['Retry-After: 120', 'Cache-Control: no-store', 'Content-Type: text/plain'], 'Rate limit exceeded', ['rate limit', 'throttle']),
  status(431, 'Request Header Fields Too Large', rate('5'), 'correct', ['GET'], ['Authorization'], ['Content-Type: text/plain'], 'Cookie header exceeds the size limit'),
  status(451, 'Unavailable For Legal Reasons', rfc(7725, '3'), 'none', ['GET'], ['Link', 'Cache-Control'], ['Link: <https://example.com/>; rel="blocked-by"', 'Content-Type: text/plain'], 'Access blocked in response to a legal demand'),
  status(500, 'Internal Server Error', semantics('15.6.1'), 'temporary', ['GET', 'POST'], ['Content-Type'], ['Content-Type: application/json', 'Cache-Control: no-store'], '{"error":"internal error","reference":"demo-42"}'),
  status(501, 'Not Implemented', semantics('15.6.2'), 'correct', ['TRACE'], ['Cache-Control'], ['Content-Type: text/plain'], 'Method is not implemented by this server'),
  status(502, 'Bad Gateway', semantics('15.6.3'), 'temporary', ['GET', 'POST'], ['Content-Type'], ['Content-Type: text/plain'], 'Invalid response from upstream'),
  status(503, 'Service Unavailable', semantics('15.6.4'), 'wait', ['GET', 'POST'], ['Retry-After', 'Date'], [`Date: ${fixedDate}`, `Retry-After: ${retryDate}`, 'Content-Type: text/plain'], 'Planned maintenance'),
  status(504, 'Gateway Timeout', semantics('15.6.5'), 'temporary', ['GET', 'POST'], ['Content-Type'], ['Content-Type: text/plain'], 'Upstream did not respond before deadline'),
  status(505, 'HTTP Version Not Supported', semantics('15.6.6'), 'correct', [], ['Content-Type'], ['Content-Type: text/plain'], 'This endpoint supports HTTP/1.1'),
  status(506, 'Variant Also Negotiates', rfc(2295, '8.1'), 'correct', ['GET'], ['Vary'], ['Content-Type: text/plain'], 'Selected variant also performs negotiation'),
  status(507, 'Insufficient Storage', rfc(4918, '11.5'), 'conditional', ['PUT'], ['Content-Type'], ['Content-Type: text/plain'], 'Storage quota exhausted'),
  status(508, 'Loop Detected', rfc(5842, '7.2'), 'correct', [], ['Content-Type'], ['Content-Type: text/plain'], 'Binding loop detected while traversing /docs'),
  status(510, 'Not Extended (OBSOLETED)', rfc(2774, '7'), 'none', [], [], 'historical'),
  status(511, 'Network Authentication Required', rate('6'), 'correct', ['GET'], ['Link', 'Cache-Control'], ['Cache-Control: no-store', 'Content-Type: text/html; charset=utf-8'], '<a href="https://example.com/network-login">Network sign-in</a>'),
];

export const methods = Object.entries(methodDefinitions).map(([key, [safe, idempotent, source]]) => {
  const name = key as Method;
  return { name, safe, idempotent, source, codes: statuses.filter(entry => entry.methods.includes(name)).map(entry => entry.code) };
});
export const headers = Object.entries(headerDefinitions).map(([key, [direction, values, source]]) => {
  const name = key as Header;
  return { name, direction, values, source, codes: statuses.filter(entry => entry.headers.includes(name)).map(entry => entry.code) };
});

export type Entry = StatusEntry | (typeof methods)[number] | (typeof headers)[number];
export const entries = { status: statuses, method: methods, header: headers };
export const entryId = (entry: Entry) => 'code' in entry ? String(entry.code) : entry.name;
export const defaultStatus = 200;

export function statusCategory(code: number): Category | undefined {
  return Number.isInteger(code) ? categories[Math.floor(code / 100) - 1] : undefined;
}

const byCode = new Map(statuses.map(entry => [entry.code, entry]));
const inRange = (code: number) => Number.isInteger(code) && code >= 100 && code <= 599;

export function lookupStatus(code: number) {
  if (!inRange(code)) return { kind: 'invalid' } as const;
  const entry = byCode.get(code);
  return entry ? { kind: 'found', entry } as const : { kind: 'unknown', code } as const;
}

export const formatStatus = (entry: StatusEntry) => `${entry.code} ${entry.name.replace(/^\(([A-Za-z]+)\)$/, '$1')}`;
export const formatResponse = (entry: StatusEntry) => entry.example;

export function parseFragment(raw: string) {
  if (raw === '') return { kind: 'default' } as const;
  if (raw === '#hsStatic' || raw === '#hsReference') return { kind: 'anchor', id: raw.slice(1) } as const;
  if (raw.length !== 4 || !/^#[1-5][0-9]{2}$/.test(raw)) return { kind: 'invalid' } as const;
  return lookupStatus(Number(raw.slice(1)));
}

export type QueryError = 'invalidQuery' | 'queryTooLong' | 'codeRange' | 'unknownCode';
export type SearchFields = Readonly<Record<string, { readonly label: string; readonly aliases?: readonly string[] }>>;
const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
const wordsPattern = /^[\p{L}\p{N}\p{M}]+(?:[ -][\p{L}\p{N}\p{M}]+)*$/u;
const malformedNumber = /^[+-]?(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+e[+-]?[0-9]+|[0-9]{4,})$/;

export function parseQuery(catalog: Catalog, raw: string):
  | { kind: 'error'; error: Exclude<QueryError, 'unknownCode'> }
  | { kind: 'all' }
  | { kind: 'prefix'; value: string }
  | { kind: 'code'; code: number }
  | { kind: 'text'; value: string; words: string[] } {
  if (raw.length > 120) return { kind: 'error', error: 'queryTooLong' };
  if (/[\p{Cc}\p{Cf}]/u.test(raw)) return { kind: 'error', error: 'invalidQuery' };
  const value = normalize(raw);
  if (!value) return { kind: 'all' };

  if (catalog === 'status') {
    if (/^#?[0-9]{3}$/.test(value)) {
      const code = Number(value.replace('#', ''));
      return inRange(code) ? { kind: 'code', code } : { kind: 'error', error: 'codeRange' };
    }
    if (/^[1-5][0-9]?$/.test(value)) return { kind: 'prefix', value };
    if (/^[0-9]{1,2}$/.test(value)) return { kind: 'error', error: 'codeRange' };
  }

  const words = value.split(' ');
  if (!wordsPattern.test(value) || words.some(word => malformedNumber.test(word) ||
    (catalog === 'status' && /^[0-9]{3}$/.test(word) && !inRange(Number(word))))) {
    return { kind: 'error', error: 'invalidQuery' };
  }
  return { kind: 'text', value, words };
}

/** Stable catalog order, with exact technical-name hits promoted in name catalogs. */
export function searchCatalog(catalog: Catalog, raw: string, category: Category | 'all', fields: SearchFields):
  | { kind: 'error'; error: QueryError }
  | { kind: 'results'; entries: Entry[] } {
  const query = parseQuery(catalog, raw);
  if (query.kind === 'error') return query;
  if (query.kind === 'code' && lookupStatus(query.code).kind === 'unknown') {
    return { kind: 'error', error: 'unknownCode' };
  }

  const matches = entries[catalog].filter(entry => {
    const isStatus = 'code' in entry;
    if (isStatus && category !== 'all' && statusCategory(entry.code) !== category) return false;
    if (query.kind === 'all') return true;
    if (query.kind === 'code') return isStatus && entry.code === query.code;
    if (query.kind === 'prefix') return isStatus && String(entry.code).startsWith(query.value);

    const id = entryId(entry);
    const local = fields[id];
    const searchable = [id, entry.name, local?.label ?? '', ...(local?.aliases ?? []), ...(isStatus ? entry.aliases : [])].map(normalize);
    return query.words.every(word => isStatus && /^[0-9]{3}$/.test(word)
      ? word === id
      : searchable.some(field => field.includes(word)));
  });
  if (catalog === 'status') return { kind: 'results', entries: matches };

  const exact = query.kind === 'text' ? query.value : '';
  return {
    kind: 'results',
    entries: matches.sort((a, b) => {
      const left = a.name.toLowerCase();
      const right = b.name.toLowerCase();
      return Number(right === exact) - Number(left === exact) || (left < right ? -1 : left > right ? 1 : 0);
    }),
  };
}
