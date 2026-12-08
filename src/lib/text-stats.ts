export const MAX_TEXT_LENGTH = 50_000;
export const TEXT_STATS_SAMPLE = '中文。 Hello hello!\n\n再见。';
export const SPEED_LIMITS = { hanPerMinute: [60, 1200], englishWordsPerMinute: [60, 600] } as const;
export const LENGTH_LIMITS = { sentence: [40, 30], paragraph: [160, 120] } as const;
export const DEFAULT_TEXT_STATS_SETTINGS = {
  hanPerMinute: 300,
  englishWordsPerMinute: 200,
  excludeStopwords: false,
};

export type TextStatsSettings = typeof DEFAULT_TEXT_STATS_SETTINGS;
export type SpeedKey = keyof typeof SPEED_LIMITS;
export type TextRange = { start: number; end: number };
export type Repeat = TextRange & { kind: 'han' | 'latin'; term: string; count: number };
export type Passage = TextRange & { number: number; startLine: number; hanCharacters: number; englishWords: number };
export type HanSegmenter = Pick<Intl.Segmenter, 'segment'>;

export const COUNT_KEYS = [
  'characters', 'charactersWithoutWhitespace', 'hanCharacters', 'englishWords', 'sentences', 'paragraphs', 'lines',
] as const;
export type Counts = Record<typeof COUNT_KEYS[number], number>;
export type TextStats = {
  ok: true;
  counts: Counts;
  readingSeconds: number;
  hanSegmentation: 'available' | 'unavailable';
  repeats: Repeat[];
  readability: {
    longSentenceCount: number;
    longParagraphCount: number;
    longSentences: Passage[];
    longParagraphs: Passage[];
  };
  unclosedFence: boolean;
};
export type TextStatsResult = TextStats | { ok: false; error: 'text-too-long' | 'invalid-speed' };

const han = /^[\p{Unified_Ideograph}〇]/u;
const letterOrNumber = /[\p{L}\p{N}]/u;
const whitespace = /\p{White_Space}/u;
const blank = /^\p{White_Space}*$/u;
const fence = /^ {0,3}(`{3,}|~{3,})/;
const fenceTail = /^[ \t]*$/;
const url = /(?<![A-Za-z0-9_])[hH][tT][tT][pP][sS]?:\/\/[^\p{White_Space}<>"'`“”‘’«»「」『』。！？；，]+/gu;
const urlTail = new Set(".,!?;:)]}");
const endings = /[。！？!?．.…]+/gu;
const latinUnit = String.raw`(?=\p{Script=Latin})\p{L}\p{M}*`;
const words = new RegExp(String.raw`[\p{Unified_Ideograph}〇]+|(?:${latinUnit})+(?:['’-](?:${latinUnit})+)*`, 'gu');
const stopwords = {
  han: new Set('的 了 和 是 在 有 与 與'.split(' ')),
  latin: new Set('a an and are as at be by for from in is it of on or that the to was were with'.split(' ')),
};
const REPORT_LIMIT = 10;

export function validSpeed(key: SpeedKey, value: number): boolean {
  const [min, max] = SPEED_LIMITS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

export function parseReadingSpeed(key: SpeedKey, input: string): number | null {
  const match = /^\p{White_Space}*([0-9]+)\p{White_Space}*$/u.exec(input);
  const value = Number(match?.[1]);
  return validSpeed(key, value) ? value : null;
}

export function createHanSegmenter(): HanSegmenter | null {
  try {
    return new Intl.Segmenter('zh', { granularity: 'word' });
  } catch {
    return null;
  }
}

function maskLinks(line: string): string {
  return line.replace(url, (match: string) => {
    const protocolEnd = match.indexOf('//') + 2;
    let end = match.length;
    while (end > protocolEnd && urlTail.has(match[end - 1])) end--;
    if (end === protocolEnd) return match;
    return ' '.repeat(end) + match.slice(end);
  });
}

function splitBody(text: string) {
  const blocks: { text: string; start: number }[] = [];
  const lineStarts: number[] = [];
  let offset = 0;
  let start = 0;
  let block: string[] = [];
  let openFence = '';
  function finishBlock() {
    if (block.length) blocks.push({ text: block.join('\n'), start });
    block = [];
  }

  for (const line of text === '' ? [] : text.split('\n')) {
    lineStarts.push(offset);
    const marker = fence.exec(line);
    if (openFence) {
      if (marker && marker[1][0] === openFence[0] && marker[1].length >= openFence.length &&
          fenceTail.test(line.slice(marker[0].length))) openFence = '';
    } else if (marker || blank.test(line)) {
      finishBlock();
      if (marker) openFence = marker[1];
    } else {
      if (!block.length) start = offset;
      block.push(maskLinks(line));
    }
    offset += line.length + 1;
  }
  finishBlock();
  return { blocks, lineStarts, unclosedFence: Boolean(openFence) };
}

function lineAt(lineStarts: number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (lineStarts[middle] <= offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

function* sentenceEnds(block: string): Iterable<number> {
  for (const match of block.matchAll(endings)) {
    const end = match.index + match[0].length;
    // A supplementary decimal digit occupies two UTF-16 code units.
    if (match[0] === '.' && /\p{Nd}$/u.test(block.slice(Math.max(0, match.index - 2), match.index)) &&
        /^\p{Nd}/u.test(block.slice(end, end + 2))) continue;
    yield end;
  }
  yield block.length;
}

export function analyzeText(
  raw: string,
  settings: TextStatsSettings = DEFAULT_TEXT_STATS_SETTINGS,
  segmenter: HanSegmenter | null = createHanSegmenter(),
): TextStatsResult {
  if (raw.length > MAX_TEXT_LENGTH) return { ok: false, error: 'text-too-long' };
  const { hanPerMinute, englishWordsPerMinute, excludeStopwords } = settings;
  if (!validSpeed('hanPerMinute', hanPerMinute) || !validSpeed('englishWordsPerMinute', englishWordsPerMinute)) {
    return { ok: false, error: 'invalid-speed' };
  }

  const text = raw.replace(/\r\n?/g, '\n');
  const { blocks, lineStarts, unclosedFence } = splitBody(text);
  const counts: Counts = {
    characters: 0, charactersWithoutWhitespace: 0, hanCharacters: 0, englishWords: 0,
    sentences: 0, paragraphs: 0, lines: lineStarts.length,
  };
  for (const character of text) {
    counts.characters++;
    if (!whitespace.test(character)) counts.charactersWithoutWhitespace++;
  }

  const repeats = new Map<string, Repeat>();
  const readability: TextStats['readability'] = {
    longSentenceCount: 0, longParagraphCount: 0, longSentences: [], longParagraphs: [],
  };
  function addWord(kind: Repeat['kind'], term: string, start: number) {
    if ([...term].length > 64) return;
    const normalized = term.normalize('NFKC');
    const word = kind === 'han' ? normalized : normalized.replaceAll('’', "'").toLowerCase();
    if (excludeStopwords && stopwords[kind].has(word)) return;
    const key = kind + ':' + word;
    const previous = repeats.get(key);
    if (previous) previous.count++;
    else repeats.set(key, { kind, term, count: 1, start, end: start + term.length });
  }

  function checkPassage(kind: 'sentence' | 'paragraph', number: number, start: number, end: number, h: number, e: number) {
    const [hanLimit, englishLimit] = LENGTH_LIMITS[kind];
    if (h <= hanLimit && e <= englishLimit) return;
    const isSentence = kind === 'sentence';
    if (isSentence) readability.longSentenceCount++;
    else readability.longParagraphCount++;
    const items = isSentence ? readability.longSentences : readability.longParagraphs;
    if (items.length < REPORT_LIMIT) {
      items.push({ number, start, end, startLine: lineAt(lineStarts, start), hanCharacters: h, englishWords: e });
    }
  }

  for (const block of blocks) {
    const first = block.text.search(letterOrNumber);
    if (first < 0) continue;
    counts.paragraphs++;
    let paragraphHan = 0;
    let paragraphEnglish = 0;
    let previousEnd = 0;
    for (const end of sentenceEnds(block.text)) {
      const sentence = block.text.slice(previousEnd, end);
      const offset = block.start + previousEnd;
      previousEnd = end;
      const start = sentence.search(letterOrNumber);
      if (start < 0) continue;
      counts.sentences++;
      let sentenceHan = 0;
      let sentenceEnglish = 0;
      for (const match of sentence.matchAll(words)) {
        const term = match[0];
        const position = offset + match.index;
        if (han.test(term)) {
          const characters = [...term];
          sentenceHan += characters.length;
          if (!segmenter) continue;
          let chunkOffset = position;
          for (let i = 0; i < characters.length; i += 1024) {
            const chunk = characters.slice(i, i + 1024).join('');
            for (const part of segmenter.segment(chunk)) {
              if (part.isWordLike) addWord('han', part.segment, chunkOffset + part.index);
            }
            chunkOffset += chunk.length;
          }
        } else {
          sentenceEnglish++;
          addWord('latin', term, position);
        }
      }
      paragraphHan += sentenceHan;
      paragraphEnglish += sentenceEnglish;
      checkPassage('sentence', counts.sentences, offset + start, block.start + end, sentenceHan, sentenceEnglish);
    }
    counts.hanCharacters += paragraphHan;
    counts.englishWords += paragraphEnglish;
    checkPassage('paragraph', counts.paragraphs, block.start + first, block.start + block.text.length,
      paragraphHan, paragraphEnglish);
  }

  // One integer numerator avoids rounding an exact whole second up due to floating-point error.
  const readingSeconds = Math.ceil(60 * (counts.hanCharacters * englishWordsPerMinute +
    counts.englishWords * hanPerMinute) / (hanPerMinute * englishWordsPerMinute));
  return {
    ok: true, counts, readingSeconds, hanSegmentation: segmenter ? 'available' : 'unavailable', readability, unclosedFence,
    repeats: [...repeats.values()].filter(item => item.count >= 2)
      .sort((a, b) => b.count - a.count || a.start - b.start).slice(0, REPORT_LIMIT),
  };
}

export function textStatsReport(result: TextStats, settings: TextStatsSettings) {
  const { hanPerMinute, englishWordsPerMinute, excludeStopwords } = settings;
  const { longSentenceCount, longParagraphCount, longSentences, longParagraphs } = result.readability;
  const passage = ({ number, startLine, hanCharacters, englishWords }: Passage) =>
    ({ number, startLine, hanCharacters, englishWords });
  return {
    schemaVersion: 1,
    counts: result.counts,
    reading: { hanPerMinute, englishWordsPerMinute, seconds: result.readingSeconds },
    excludeStopwords,
    repeats: {
      hanSegmentation: result.hanSegmentation,
      items: result.repeats.map(({ kind, term, count }) => ({ kind, term, count })),
    },
    readability: {
      longSentenceCount, longParagraphCount,
      longSentences: longSentences.map(passage), longParagraphs: longParagraphs.map(passage),
    },
    unclosedFence: result.unclosedFence,
  };
}
