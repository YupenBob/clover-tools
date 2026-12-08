import type { Lang } from './i18n';
import type { TextStatsCopy } from './text-stats-i18n';
import { COUNT_KEYS, LENGTH_LIMITS, type TextStats, type TextStatsSettings } from './text-stats.ts';

export function formatStatsText(template: string, values: Record<string, string | number>) {
  return template.replace(/\{([a-z]+)\}/gi, (token, key: string) => Object.hasOwn(values, key) ? String(values[key]) : token);
}

export function statsSummary(t: TextStatsCopy, counts?: TextStats['counts'], missing = false) {
  return (['characters', 'hanCharacters', 'englishWords'] as const)
    .map(key => `${missing ? '—' : (counts?.[key] ?? 0)} ${t[key]}`).join(' · ');
}

export function readingDuration(lang: Lang, seconds: number) {
  const locale = lang === 'tw' ? 'zh-Hant' : lang;
  const unit = (value: number, unit: 'minute' | 'second') => new Intl.NumberFormat(locale, {
    style: 'unit', unit, unitDisplay: 'short', useGrouping: false,
  }).format(value);
  const minutes = Math.floor(seconds / 60);
  return [minutes ? unit(minutes, 'minute') : '', unit(seconds % 60, 'second')].filter(Boolean).join(' ');
}

export function readabilityRules(t: TextStatsCopy) {
  const [[sentenceHan, sentenceEnglish], [paragraphHan, paragraphEnglish]] = [LENGTH_LIMITS.sentence, LENGTH_LIMITS.paragraph];
  return formatStatsText(t.methodLengths, { sentenceHan, sentenceEnglish, paragraphHan, paragraphEnglish });
}

export function passageLabel(t: TextStatsCopy, kind: 'sentence' | 'paragraph', item: TextStats['readability']['longSentences'][number]) {
  return [
    formatStatsText(kind === 'sentence' ? t.sentenceItem : t.paragraphItem, { number: item.number }),
    formatStatsText(t.startLine, { line: item.startLine }),
    formatStatsText(t.lengths, { han: item.hanCharacters, english: item.englishWords }),
  ].join(' · ');
}

export function plainTextReport(lang: Lang, t: TextStatsCopy, result: TextStats, settings: TextStatsSettings) {
  return [
    t.statistics, ...COUNT_KEYS.map(key => `${t[key]}: ${result.counts[key]}`), '',
    `${t.readingTime}: ${readingDuration(lang, result.readingSeconds)}`,
    `${t.hanSpeed}: ${settings.hanPerMinute}`, `${t.englishSpeed}: ${settings.englishWordsPerMinute}`, '',
    t.repeats, `${t.excludeStopwords}: ${settings.excludeStopwords ? t.on : t.off}`,
    ...(result.repeats.length ? result.repeats.map(item =>
      `${item.term} × ${item.count} (${item.kind === 'han' ? t.hanKind : t.latinKind})`) : [t.noRepeats]),
    ...(result.hanSegmentation === 'unavailable' ? [t.hanSegmentationUnavailable] : []), '',
    `${t.longSentences}: ${result.readability.longSentenceCount}`,
    ...result.readability.longSentences.map(item => passageLabel(t, 'sentence', item)),
    `${t.longParagraphs}: ${result.readability.longParagraphCount}`,
    ...result.readability.longParagraphs.map(item => passageLabel(t, 'paragraph', item)),
    ...(!result.readability.longSentenceCount && !result.readability.longParagraphCount ? [t.noLongPassages] : []),
    ...(result.unclosedFence ? ['', t.unclosedFence] : []),
  ].join('\n');
}
