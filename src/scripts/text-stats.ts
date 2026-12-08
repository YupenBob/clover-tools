import presentation from '../../data/tool-presentation/text-stats.json';
import {
  analyzeText, COUNT_KEYS, createHanSegmenter, DEFAULT_TEXT_STATS_SETTINGS, parseReadingSpeed, TEXT_STATS_SAMPLE,
  textStatsReport, type Passage, type TextRange, type TextStats, type TextStatsSettings,
} from '../lib/text-stats';
import type { TextStatsCopy } from '../lib/text-stats-i18n';
import { formatStatsText, passageLabel, plainTextReport, readingDuration, statsSummary } from '../lib/text-stats-report';
import type { Lang } from '../lib/i18n';

const DEBOUNCE_MS = 180;
type View = 'quiet' | 'hover' | 'focus' | 'pinned' | 'settings' | 'fullscreen';
type Mode = 'inline' | 'fullscreen' | 'fallback';
type Process = 'empty' | 'pending' | 'ready' | 'invalid' | 'failed';

const workspace = document.querySelector<HTMLElement>(presentation.primary.root);
if (workspace) initialize(workspace);

function initialize(root: HTMLElement) {
  const { autoHideMs, revealTriggers, shortcuts, settingsInitiallyOpen } = presentation.interaction;
  const t: TextStatsCopy = JSON.parse(root.dataset.copy!);
  const lang = root.dataset.lang as Lang;
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#textStats' + id)!;
  const editor = get<HTMLTextAreaElement>('Input');
  const summary = get('Summary');
  const live = get('Live');
  const exit = get<HTMLAnchorElement>('Exit');
  const settingsToggle = get<HTMLButtonElement>('SettingsToggle');
  const settingsForm = get<HTMLFormElement>('Settings');
  const segmenter = createHanSegmenter();
  const report = get('Report');
  const reportData = get('ReportData');
  const notice = get('AnalysisMessage');
  const retry = get<HTMLButtonElement>('Retry');
  const sample = get<HTMLButtonElement>('Sample');
  const clear = get<HTMLButtonElement>('Clear');
  const copyText = get<HTMLButtonElement>('CopyText');
  const copyJson = get<HTMLButtonElement>('CopyJson');
  const copyStatus = get('CopyStatus');
  const manual = get('Manual');
  const manualText = get<HTMLTextAreaElement>('ManualText');
  const stopwords = get<HTMLInputElement>('Stopwords');
  const repeats = get('Repeats');
  const sentences = get('Sentences');
  const paragraphs = get('Paragraphs');
  const reading = get('ReadingTime');
  const countValues = COUNT_KEYS.map(key => [key, root.querySelector<HTMLElement>(`[data-count="${key}"]`)!] as const);
  const speedFields = ([
    { key: 'hanPerMinute', message: t.errorHanSpeed },
    { key: 'englishWordsPerMinute', message: t.errorEnglishSpeed },
  ] as const).map(({ key, message }) => ({
    key, message, input: get<HTMLInputElement>('-' + key), error: get('-' + key + '-error'),
  }));

  let settings = { ...DEFAULT_TEXT_STATS_SETTINGS };
  let view: View = 'quiet';
  let mode: Mode = 'inline';
  let process: Process = 'empty';
  let previousView: Exclude<View, 'settings'> = 'quiet';
  let previousFocus: HTMLElement | null = null;
  let hoverTimer: number | undefined;
  let timer: number | undefined;
  let frame: number | undefined;
  let version = 0;
  let result: TextStats | null = null;
  let composing = false;
  let restoringFocus = false;
  let copying = false;
  let active = true;
  let fullscreenVersion = 0;
  let fullscreenRequest = false;
  let lastPointer: [number, number] | undefined;
  const degradation = new Set<string>();

  function announce(message: string) {
    live.textContent = message;
  }

  function mark(reason: string, enabled: boolean) {
    if (enabled) degradation.add(reason);
    else degradation.delete(reason);
    if (degradation.size) root.dataset.presentationDegraded = [...degradation].join(' ');
    else delete root.dataset.presentationDegraded;
  }

  function paintView() {
    const expanded = view !== 'quiet' && view !== 'fullscreen';
    root.dataset.presentationState = view === 'quiet'
      ? (!segmenter || process === 'failed' ? 'degraded' : 'primary')
      : view === 'settings' ? 'settingsOpen' : view === 'fullscreen' ? 'fullscreen' : 'reveal';
    root.dataset.presentationMode = mode;
    exit.setAttribute('aria-expanded', String(expanded));
    exit.setAttribute('aria-label', mode === 'inline' ? t.expandWorkspace : t.exitFullscreen);
    settingsToggle.setAttribute('aria-expanded', String(view === 'settings'));
    settingsToggle.textContent = view === 'settings' ? t.closeSettings : t.settings;
  }

  function restartHoverTimer() {
    window.clearTimeout(hoverTimer);
    if (view === 'hover') {
      hoverTimer = window.setTimeout(() => {
        if (view === 'hover' && !root.contains(document.activeElement)) setView('quiet');
      }, autoHideMs);
    }
  }

  function setView(next: View) {
    view = next;
    paintView();
    restartHoverTimer();
  }

  function focus(element: HTMLElement, preventScroll = false) {
    restoringFocus = true;
    element.focus({ preventScroll });
    restoringFocus = false;
  }

  function syncButtons() {
    sample.disabled = composing || editor.value !== '';
    clear.disabled = editor.value === '';
    copyText.disabled = copyJson.disabled = !result || copying;
  }

  function setProcess(next: Process) {
    process = next;
    root.dataset.process = next;
    report.setAttribute('aria-busy', String(next === 'pending'));
    get('Busy').hidden = next !== 'pending';
    if (next === 'invalid') editor.setAttribute('aria-invalid', 'true');
    else editor.removeAttribute('aria-invalid');
    notice.classList.toggle('stats-error', next === 'invalid' || next === 'failed');
    notice.hidden = next === 'ready';
    notice.textContent = {
      empty: t.emptyReport, pending: t.loading, ready: '', invalid: t.errorTooLong, failed: t.analysisError,
    }[next];
    retry.hidden = next !== 'failed';
    if (next !== 'failed') mark('analysis', false);
    summary.textContent = statsSummary(t, result?.counts, Boolean(editor.value) && !result);
    syncButtons();
    paintView();
  }

  function clearManual() {
    manual.hidden = true;
    manualText.value = '';
    copyStatus.hidden = true;
    copyStatus.textContent = '';
    mark('clipboard', false);
  }

  function cancelAnalysis() {
    window.clearTimeout(timer);
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }

  function invalidate() {
    cancelAnalysis();
    version++;
    result = null;
    reportData.hidden = true;
    repeats.replaceChildren();
    sentences.replaceChildren();
    paragraphs.replaceChildren();
    for (const [, element] of countValues) element.textContent = '';
    for (const id of ['AppliedHan', 'AppliedEnglish', 'SentenceTotal', 'ParagraphTotal']) get(id).textContent = '';
    reading.textContent = '';
    delete reading.dataset.seconds;
    clearManual();
  }

  function locate(range: TextRange, snapshot: TextStats) {
    if (result !== snapshot) return;
    setView('pinned');
    focus(editor);
    editor.setSelectionRange(range.start, range.end);
  }

  function locationButton(text: string, label: string, range: TextRange, snapshot: TextStats) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'stats-locate';
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => locate(range, snapshot));
    return button;
  }

  function drawPassages(list: HTMLElement, kind: 'sentence' | 'paragraph', items: Passage[], snapshot: TextStats) {
    const rows = items.map(item => {
      const row = document.createElement('li');
      const description = passageLabel(t, kind, item);
      const button = locationButton(description, formatStatsText(t.locatePassage, { passage: description }), item, snapshot);
      button.dataset.line = String(item.startLine);
      row.append(button);
      return row;
    });
    list.replaceChildren(...rows);
  }

  function showResult(next: TextStats, applied: TextStatsSettings) {
    for (const [key, element] of countValues) element.textContent = String(next.counts[key]);
    reading.textContent = readingDuration(lang, next.readingSeconds);
    reading.dataset.seconds = String(next.readingSeconds);
    get('AppliedHan').textContent = String(applied.hanPerMinute);
    get('AppliedEnglish').textContent = String(applied.englishWordsPerMinute);
    get('Unclosed').hidden = !next.unclosedFence;
    get('NoRepeats').hidden = next.repeats.length > 0;
    get('RepeatTable').hidden = next.repeats.length === 0;
    repeats.replaceChildren(...next.repeats.map(item => {
      const row = document.createElement('tr');
      row.insertCell().append(locationButton(item.term, formatStatsText(t.locateOccurrence, { term: item.term }), item, next));
      row.insertCell().textContent = item.kind === 'han' ? t.hanKind : t.latinKind;
      row.insertCell().textContent = String(item.count);
      return row;
    }));
    const { longSentenceCount, longParagraphCount, longSentences, longParagraphs } = next.readability;
    get('SentenceTotal').textContent = String(longSentenceCount);
    get('ParagraphTotal').textContent = String(longParagraphCount);
    get('NoLong').hidden = longSentenceCount + longParagraphCount > 0;
    drawPassages(sentences, 'sentence', longSentences, next);
    drawPassages(paragraphs, 'paragraph', longParagraphs, next);
    reportData.hidden = false;
    result = next;
    setProcess('ready');
    announce([summary.textContent, next.hanSegmentation === 'unavailable' ? t.hanSegmentationUnavailable : ''].filter(Boolean).join(' '));
  }

  function schedule(delay = DEBOUNCE_MS) {
    invalidate();
    if (!editor.value && !composing) {
      setProcess('empty');
      announce(segmenter ? '' : t.hanSegmentationUnavailable);
      return;
    }
    setProcess('pending');
    announce(t.loading);
    if (composing || !active) return;
    const current = version;
    const applied = settings;
    const draft = editor.value;
    timer = window.setTimeout(() => {
      // Queue the analysis after a rendering opportunity so the busy state can paint first.
      frame = requestAnimationFrame(() => {
        frame = undefined;
        timer = window.setTimeout(() => {
          if (!active || current !== version || composing) return;
          try {
            const next = analyzeText(draft, applied, segmenter);
            if (next.ok) showResult(next, applied);
            else if (next.error === 'text-too-long') {
              setProcess('invalid');
              announce(t.errorTooLong);
            } else failAnalysis();
          } catch {
            failAnalysis();
          }
        }, 0);
      });
    }, delay);
  }

  function failAnalysis() {
    invalidate();
    mark('analysis', true);
    setProcess('failed');
    announce(t.analysisError);
  }

  function setFieldError(field: typeof speedFields[number], message: string) {
    field.error.textContent = message;
    field.error.hidden = !message;
    if (message) field.input.setAttribute('aria-invalid', 'true');
    else field.input.removeAttribute('aria-invalid');
  }

  function syncSettings() {
    for (const field of speedFields) {
      field.input.value = String(settings[field.key]);
      setFieldError(field, '');
    }
    stopwords.checked = settings.excludeStopwords;
  }

  function toggleSettings() {
    if (view === 'settings') {
      const target = previousFocus;
      setView(previousView);
      focus(target?.isConnected && target.getClientRects().length ? target : exit, true);
      return;
    }
    previousView = view;
    const focused = document.activeElement;
    previousFocus = focused instanceof HTMLElement && focused !== document.body ? focused : null;
    syncSettings();
    setView('settings');
    focus(speedFields[0].input);
  }

  function collapse() {
    setView('quiet');
    focus(exit, true);
  }

  function exitNativeFullscreen() {
    if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => {});
  }

  function leaveFullscreen() {
    fullscreenVersion++;
    mode = 'inline';
    collapse();
    exitNativeFullscreen();
  }

  function useFullscreenFallback() {
    mode = 'fallback';
    paintView();
    mark('fullscreen', true);
    get('FullscreenNotice').hidden = false;
    announce(t.fullscreenFallback);
  }

  async function toggleFullscreen() {
    if (mode !== 'inline') {
      leaveFullscreen();
      return;
    }
    const current = ++fullscreenVersion;
    mode = 'fullscreen';
    setView('fullscreen');
    focus(exit, true);
    if (!root.requestFullscreen || fullscreenRequest) {
      useFullscreenFallback();
      return;
    }
    fullscreenRequest = true;
    try {
      await root.requestFullscreen();
      if (current === fullscreenVersion) {
        mark('fullscreen', false);
        get('FullscreenNotice').hidden = true;
      } else if (mode !== 'fullscreen') exitNativeFullscreen();
    } catch {
      if (current === fullscreenVersion && active) useFullscreenFallback();
    } finally {
      fullscreenRequest = false;
    }
  }

  async function copy(format: 'text' | 'json') {
    if (!result || copying) return;
    const current = version;
    const viewAtStart = view;
    const data = format === 'text' ? plainTextReport(lang, t, result, settings) :
      JSON.stringify(textStatsReport(result, settings), null, 2);
    copying = true;
    clearManual();
    syncButtons();
    try {
      await navigator.clipboard.writeText(data);
      if (!active || current !== version) return;
      copyStatus.textContent = t.copied;
      copyStatus.hidden = false;
      announce(t.copied);
    } catch {
      if (!active || current !== version) return;
      mark('clipboard', true);
      copyStatus.textContent = t.manualCopy;
      copyStatus.hidden = false;
      manualText.value = data;
      manual.hidden = false;
      announce(t.manualCopy);
      if (mode === 'inline' && view === viewAtStart) {
        setView('pinned');
        focus(manualText);
        manualText.select();
      }
    } finally {
      copying = false;
      if (active) syncButtons();
    }
  }

  const keyboardActions: Record<string, () => void> = {
    execute: () => { if (view !== 'settings') schedule(0); },
    settings: toggleSettings,
    fullscreen: () => { void toggleFullscreen(); },
    exit: () => {
      if (view === 'settings') toggleSettings();
      else if (mode !== 'inline') leaveFullscreen();
      else if (view !== 'quiet') collapse();
    },
  };

  exit.href = '#textStatsReveal';
  exit.setAttribute('aria-controls', 'textStatsReveal');
  exit.addEventListener('click', event => {
    event.preventDefault();
    if (mode !== 'inline') leaveFullscreen();
    else if (view !== 'settings') setView('pinned');
  });
  get('Collapse').addEventListener('click', () => mode === 'inline' ? collapse() : leaveFullscreen());
  get('Fullscreen').addEventListener('click', () => { void toggleFullscreen(); });
  settingsToggle.addEventListener('click', toggleSettings);
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === root) {
      if (mode !== 'fullscreen') exitNativeFullscreen();
    } else if (mode === 'fullscreen' && !fullscreenRequest) leaveFullscreen();
  });
  document.addEventListener('keydown', event => {
    if (!revealTriggers.includes('keyboard') || event.defaultPrevented || event.repeat ||
        event.isComposing || composing || event.keyCode === 229) return;
    const chord = [event.ctrlKey && 'Control', event.metaKey && 'Meta', event.altKey && 'Alt',
      event.shiftKey && 'Shift', event.key].filter(Boolean).join('+');
    const action = (shortcuts as Record<string, string>)[chord];
    if (!action) return;
    event.preventDefault();
    keyboardActions[action]();
  });
  document.addEventListener('pointermove', event => {
    if (!revealTriggers.includes('pointer') || event.pointerType !== 'mouse' || event.buttons || mode !== 'inline') return;
    if (lastPointer?.[0] === event.clientX && lastPointer[1] === event.clientY) return;
    lastPointer = [event.clientX, event.clientY];
    if (view === 'hover') restartHoverTimer();
    else if (view === 'quiet' && !editor.matches(':focus') && !(event.target instanceof Element && event.target.closest('#textStatsExit, #textStatsInput'))) setView('hover');
  });
  root.addEventListener('focusout', restartHoverTimer);
  editor.addEventListener('focus', () => {
    if (revealTriggers.includes('focus') && !restoringFocus && mode === 'inline' &&
        (view === 'quiet' || view === 'hover')) setView('focus');
  });
  editor.addEventListener('click', () => {
    if (mode === 'inline' && view === 'quiet') setView('focus');
  });

  editor.addEventListener('compositionstart', () => {
    composing = true;
    schedule();
  });
  editor.addEventListener('compositionend', () => {
    composing = false;
    schedule();
  });
  editor.addEventListener('input', () => schedule());
  retry.addEventListener('click', () => {
    focus(editor);
    schedule(0);
  });
  sample.addEventListener('click', () => {
    if (composing || editor.value !== '') return;
    editor.value = TEXT_STATS_SAMPLE;
    setView('pinned');
    focus(editor);
    schedule();
  });
  clear.addEventListener('click', () => {
    editor.value = '';
    composing = false;
    schedule();
    focus(editor);
    announce(t.cleared);
  });

  for (const field of speedFields) {
    field.input.addEventListener('input', () => {
      if (parseReadingSpeed(field.key, field.input.value) !== null) setFieldError(field, '');
    });
  }
  settingsForm.addEventListener('submit', event => {
    event.preventDefault();
    const next = { ...settings, excludeStopwords: stopwords.checked };
    let invalid: HTMLInputElement | undefined;
    for (const field of speedFields) {
      const value = parseReadingSpeed(field.key, field.input.value);
      setFieldError(field, value === null ? field.message : '');
      if (value === null) invalid ??= field.input;
      else next[field.key] = value;
    }
    if (invalid) {
      focus(invalid);
      announce(speedFields.filter(field => !field.error.hidden).map(field => field.message).join(' '));
      return;
    }
    settings = next;
    syncSettings();
    schedule();
  });
  get('Reset').addEventListener('click', () => {
    settings = { ...DEFAULT_TEXT_STATS_SETTINGS };
    syncSettings();
    schedule();
  });
  copyText.addEventListener('click', () => { void copy('text'); });
  copyJson.addEventListener('click', () => { void copy('json'); });
  window.addEventListener('pagehide', () => {
    active = false;
    version++;
    fullscreenVersion++;
    cancelAnalysis();
    window.clearTimeout(hoverTimer);
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    active = true;
    if (process === 'pending') schedule();
    else restartHoverTimer();
  });
  mark('han-segmentation', !segmenter);
  get('Segmentation').hidden = Boolean(segmenter);
  if (settingsInitiallyOpen) toggleSettings();
  if (editor.value) schedule();
  else {
    setProcess('empty');
    if (!segmenter) announce(t.hanSegmentationUnavailable);
  }
}
