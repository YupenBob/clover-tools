import presentation from '../../data/tool-presentation/ulid-generator.json';
import {
  DEFAULT_COUNT, SORT_SAMPLE, generateUlids, isUlidTimestamp, parseCount, parseTimestamp,
  parseUlids, serializeUlids, sortUlids, utcIso,
  type UlidRecord, type UlidResult, type SortReport,
} from '../lib/ulid-generator';
import { formatUlidText, type UlidCopy } from '../lib/ulid-generator-i18n';

type Process = 'empty' | 'busy' | 'success' | 'error';
type Action = 'generate' | 'parse';

const { timeZone: utcZone, hourCycle } = presentation.primary.slots[1].format;
const shortcuts: Readonly<Record<string, string>> = presentation.interaction.shortcuts;
const triggers = new Set(presentation.interaction.revealTriggers);

function localTime(record: UlidRecord, t: UlidCopy): string {
  const fallback = () => formatUlidText(t.localFallback, { utc: utcIso(record), zone: utcZone! });
  try {
    const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone) return fallback();
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      calendar: 'iso8601',
      numberingSystem: 'latn',
      hourCycle: hourCycle as 'h23' | 'h12',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
      timeZoneName: 'longOffset',
    });
    const parts = Object.fromEntries(formatter.formatToParts(record.timestampMs).map(({ type, value }) => [type, value]));
    const offset = /^GMT(?:([+-]\d{2}:\d{2}(?::\d{2})?))?$/.exec(parts.timeZoneName);
    if (!offset || !parts.year || !parts.month || !parts.day || !parts.hour ||
        !parts.minute || !parts.second || !parts.fractionalSecond) return fallback();
    const year = parts.year.length > 4 ? '+' + parts.year.padStart(6, '0') : parts.year.padStart(4, '0');
    const zone = offset[1]?.replace('-', '−') ?? '+00:00';
    return `${year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond} ${timeZone} (${utcZone}${zone})`;
  } catch {
    return fallback();
  }
}

function mount(root: HTMLElement) {
  const t: UlidCopy = JSON.parse(root.dataset.copy ?? '');
  const msg = (key: keyof UlidCopy, values: Record<string, string | number>) => formatUlidText(t[key], values);
  const el = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#ulid' + id)!;
  const exit = el<HTMLAnchorElement>('Exit');
  const input = el<HTMLTextAreaElement>('Input');
  const count = el<HTMLInputElement>('Count');
  const generate = el<HTMLButtonElement>('Generate');
  const parse = el<HTMLButtonElement>('Parse');
  const clear = el<HTMLButtonElement>('Clear');
  const settingsToggle = el<HTMLButtonElement>('SettingsToggle');
  const fullscreenToggle = el<HTMLButtonElement>('Fullscreen');
  const timeSource = el<HTMLSelectElement>('TimeSource');
  const fixedTime = el<HTMLInputElement>('FixedTime');
  const selectOrder = el<HTMLSelectElement>('Order');
  const result = el('Results');
  const rows = el('Rows');
  const summary = el('PrimaryResult');
  const live = el('Live');
  const errorBox = el('Errors');
  const errorList = el('ErrorList');
  const firstError = el<HTMLButtonElement>('FirstError');
  const manualText = el<HTMLTextAreaElement>('ManualText');
  const exportStatus = el('ExportStatus');
  const copySelected = el<HTMLButtonElement>('CopySelected');
  const copyAll = el<HTMLButtonElement>('CopyAll');
  const downloadTxt = el<HTMLButtonElement>('DownloadTxt');
  const downloadCsv = el<HTMLButtonElement>('DownloadCsv');
  const outputControls = [copySelected, copyAll, downloadTxt, downloadCsv];

  let process: Process = 'empty';
  let sourceVersion = 0;
  let exportVersion = 0;
  let fullscreenVersion = 0;
  let pendingFullscreen: number | undefined;
  let nativeFullscreen = false;
  let leavingFullscreen = false;
  let fullscreenFailure = false;
  let expanded = location.hash === '#ulidStatic';
  let settingsOpen = presentation.interaction.settingsInitiallyOpen;
  let previousViewExpanded = false;
  let previousFocus: HTMLElement | null = null;
  let pointerOnly = false;
  let hoveredControl: Element | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let suppressFocusReveal = false;
  let records: UlidRecord[] = [];
  let sortedRecords: UlidRecord[] = [];
  let selected: UlidRecord | undefined;
  let firstBadLine: number | undefined;
  let manualSource = '';
  const degraded = new Set<string>();

  function announce(message: string) {
    live.textContent = message;
  }

  function markDegraded(reason: string, failed: boolean) {
    if (failed) degraded.add(reason);
    else degraded.delete(reason);
    if (degraded.size) root.dataset.presentationDegraded = [...degraded].join(' ');
    else delete root.dataset.presentationDegraded;
  }

  function renderView() {
    root.dataset.presentationState = settingsOpen ? 'settingsOpen' : expanded ? 'reveal'
      : nativeFullscreen ? 'fullscreen' : fullscreenFailure ? 'degraded' : 'primary';
    root.dataset.presentationMode = nativeFullscreen ? 'fullscreen'
      : fullscreenFailure || pendingFullscreen !== undefined ? 'fallback' : 'inline';
    exit.setAttribute('aria-label', expanded && !pointerOnly ? t.collapse : t.exitWorkspace);
    exit.setAttribute('aria-expanded', String(expanded));
    const capability = el('Capability');
    capability.textContent = fullscreenFailure ? t.fullscreenFallback : '';
    capability.hidden = !fullscreenFailure;
    settingsToggle.textContent = settingsOpen ? t.closeSettings : t.settings;
    settingsToggle.setAttribute('aria-expanded', String(settingsOpen));
    fullscreenToggle.textContent = nativeFullscreen ? t.exitFullscreen : t.fullscreen;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    if (!pointerOnly || !expanded || settingsOpen || process === 'busy' ||
        hoveredControl || root.contains(document.activeElement)) return;
    hideTimer = setTimeout(() => {
      expanded = false;
      pointerOnly = false;
      renderView();
    }, presentation.interaction.autoHideMs);
  }

  function reveal(byPointer = false) {
    if (!expanded) {
      expanded = true;
      pointerOnly = byPointer;
      renderView();
    }
    if (!byPointer && pointerOnly) {
      pointerOnly = false;
      renderView();
    }
    scheduleHide();
  }

  function focusExit() {
    suppressFocusReveal = true;
    exit.focus({ preventScroll: true });
    suppressFocusReveal = false;
  }

  function collapse() {
    fullscreenVersion++;
    exportVersion++;
    settingsOpen = false;
    expanded = false;
    pointerOnly = false;
    hoveredControl = null;
    clearTimeout(hideTimer);
    renderView();
    focusExit();
  }

  function setSettings(open: boolean, focus = true) {
    if (open === settingsOpen) return;
    fullscreenVersion++;
    if (open) {
      previousViewExpanded = expanded;
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      reveal();
      settingsOpen = true;
      renderView();
      if (focus) timeSource.focus();
    } else {
      settingsOpen = false;
      if (!previousViewExpanded) collapse();
      else {
        renderView();
        if (focus) (previousFocus && root.contains(previousFocus) ? previousFocus : settingsToggle).focus();
      }
    }
  }

  function syncFixedField() {
    fixedTime.disabled = timeSource.value !== 'fixed';
    el('FixedField').hidden = fixedTime.disabled;
  }

  function setProcess(next: Process) {
    process = next;
    root.dataset.process = next;
    const busy = next === 'busy';
    result.setAttribute('aria-busy', String(busy));
    el('Progress').hidden = !busy;
    generate.disabled = busy;
    parse.disabled = busy;
    for (const control of outputControls) control.disabled = busy || records.length === 0;
    scheduleHide();
  }

  function clearError() {
    firstBadLine = undefined;
    errorBox.hidden = true;
    errorList.replaceChildren();
    errorList.hidden = true;
    firstError.hidden = true;
    for (const field of [input, count, fixedTime]) field.removeAttribute('aria-invalid');
  }

  function clearExport() {
    exportVersion++;
    el('Manual').hidden = true;
    manualSource = '';
    manualText.value = '';
    exportStatus.hidden = true;
    exportStatus.textContent = '';
    markDegraded('clipboard', false);
    markDegraded('download', false);
  }

  function displayRecords() {
    return selectOrder.value === 'ascending' ? sortedRecords : records;
  }

  function updateSelection() {
    if (!selected) {
      summary.textContent = t.emptyResult;
      return;
    }
    const { id, line, time, randomness, timestampMs } = selected;
    const utc = utcIso(selected);
    summary.textContent = `${records.length} ULID · ${id} · ${utc}`;
    el('SelectedRow').textContent = msg('selectedRow', { line });
    el('TimePart').textContent = time;
    el('RandomPart').textContent = randomness;
    el('Unix').textContent = String(timestampMs);
    el('Utc').textContent = utc;
    el('Local').textContent = localTime(selected, t);
    for (const button of rows.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.line === String(line)));
    }
  }

  function renderRows() {
    rows.replaceChildren(...displayRecords().map(({ id, line }) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const lineLabel = document.createElement('span');
      const code = document.createElement('code');
      button.type = 'button';
      button.dataset.line = String(line);
      lineLabel.textContent = msg('rowLine', { line });
      code.textContent = id;
      button.append(lineLabel, code);
      item.append(button);
      return item;
    }));
    updateSelection();
  }

  function renderList(container: HTMLElement, messages: string[]) {
    container.replaceChildren(...messages.map(message => {
      const li = document.createElement('li');
      li.textContent = message;
      return li;
    }));
    container.hidden = messages.length === 0;
  }

  function renderReport(report: SortReport) {
    el('SortStatus').textContent = t[report.status];
    renderList(el('SortCounts'), [
      msg('lexicalDrops', { count: report.lexicalDrops.length }),
      msg('timeRegressions', { count: report.timeRegressions.length }),
      msg('duplicates', { count: report.duplicates.length }),
    ]);
    renderList(el('SortIssues'), [
      ...report.lexicalDrops.map(issue => msg('lexicalIssue', issue)),
      ...report.timeRegressions.map(issue => msg('timeIssue', issue)),
      ...report.duplicates.map(issue => msg('duplicateIssue', issue)),
    ]);
  }

  function clearResults() {
    records = [];
    sortedRecords = [];
    selected = undefined;
    rows.replaceChildren();
    for (const id of ['SortStatus', 'SortCounts', 'SortIssues', 'SelectedRow', 'TimePart', 'RandomPart', 'Unix', 'Utc', 'Local']) {
      el(id).replaceChildren();
    }
    el('ValidResults').hidden = true;
    updateSelection();
  }

  function invalidateSource() {
    sourceVersion++;
    clearError();
    clearResults();
    clearExport();
    markDegraded('crypto', false);
    setProcess('empty');
    announce('');
  }

  function locateError() {
    input.focus();
    if (firstBadLine === undefined) return;
    const lines = input.value.split('\n');
    const index = firstBadLine - 1;
    const offset = lines.slice(0, index).reduce((length, line) => length + line.length + 1, 0);
    input.setSelectionRange(offset, offset + (lines[index]?.length ?? 0));
  }

  function showError(message: string, field?: HTMLElement, announcement = message) {
    el('ErrorSummary').textContent = message;
    errorBox.hidden = false;
    setProcess('error');
    field?.setAttribute('aria-invalid', 'true');
    announce(announcement);
  }

  function finish(outcome: UlidResult) {
    if (outcome.ok) {
      records = outcome.records;
      sortedRecords = sortUlids(records);
      selected = records[0];
      renderRows();
      renderReport(outcome.report);
      el('ValidResults').hidden = false;
      setProcess('success');
      announce(msg('completed', { count: records.length }));
      return;
    }

    const first = outcome.errors[0];
    if ('line' in first) {
      clearResults();
      firstBadLine = first.line;
      const labels = { length: 'errorLength', characters: 'errorCharacters', timestampOverflow: 'errorTimestampOverflow' } as const;
      renderList(errorList, outcome.errors.flatMap(error => 'line' in error
        ? [msg('errorLine', { line: error.line, reason: t[labels[error.code]] })] : []));
      firstError.hidden = false;
      const summaryText = msg('errorSummary', { count: outcome.errors.length });
      showError(summaryText, input, `${summaryText} ${errorList.firstElementChild?.textContent ?? ''}`);
      if (expanded) locateError();
    } else {
      const errors = {
        emptyInput: 'errorEmpty', inputTooLong: 'errorTooLong', tooManyLines: 'errorTooMany',
        count: 'errorCount', timestamp: 'errorTimestamp', seed: 'cryptoUnavailable', randomOverflow: 'randomOverflow',
      } as const;
      const parseError = ['emptyInput', 'inputTooLong', 'tooManyLines'].includes(first.code);
      if (parseError) clearResults();
      showError(t[errors[first.code]], parseError ? input : undefined);
    }
  }

  async function execute(action: Action) {
    if (process === 'busy') return;
    reveal();
    const version = ++sourceVersion;
    const text = input.value;
    const quantity = parseCount(count.value);
    const fixed = timeSource.value === 'fixed';
    const timestamp = action === 'generate' ? (fixed ? parseTimestamp(fixedTime.value) : Date.now()) : undefined;
    clearError();
    clearExport();
    markDegraded('crypto', false);
    setProcess('busy');
    announce(t.loading);
    // Give the busy state a paint before submitting even a small synchronous batch.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    if (version !== sourceVersion) return;

    if (action === 'parse') {
      finish(parseUlids(text));
    } else if (quantity === undefined) {
      clearResults();
      showError(t.errorCount, count);
      if (expanded) count.focus();
    } else if (timestamp === undefined || !isUlidTimestamp(timestamp)) {
      clearResults();
      showError(fixed ? t.errorTimestamp : t.errorDeviceTime, fixed ? fixedTime : undefined);
      if (fixed && expanded) {
        setSettings(true, false);
        fixedTime.focus();
      }
    } else {
      let seed: Uint8Array;
      try {
        seed = globalThis.crypto.getRandomValues(new Uint8Array(10));
      } catch {
        markDegraded('crypto', true);
        showError(t.cryptoUnavailable);
        return;
      }
      finish(generateUlids(timestamp, quantity, seed));
    }
  }

  function setExportStatus(message: string) {
    exportStatus.textContent = message;
    exportStatus.hidden = false;
    announce(message);
  }

  function provideManual(text: string, message: string) {
    el('Manual').hidden = false;
    manualSource = text;
    manualText.value = text;
    setExportStatus(message);
    if (expanded) {
      manualText.focus();
      manualText.select();
    }
  }

  async function copy(text: string) {
    clearExport();
    const version = exportVersion;
    try {
      await navigator.clipboard.writeText(text);
      if (version === exportVersion) setExportStatus(t.copied);
    } catch {
      if (version !== exportVersion) return;
      markDegraded('clipboard', true);
      provideManual(text, t.manualCopy);
    }
  }

  function download(format: 'txt' | 'csv') {
    clearExport();
    const text = serializeUlids(displayRecords(), format);
    const filename = 'ulids.' + format;
    try {
      const url = URL.createObjectURL(new Blob([text], { type: `text/${format === 'csv' ? 'csv' : 'plain'};charset=utf-8` }));
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = filename;
        link.setAttribute('data-astro-prefetch', 'false');
        root.append(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setExportStatus(msg('downloadStarted', { filename }));
    } catch {
      markDegraded('download', true);
      provideManual(text, t.manualDownload);
    }
  }

  function reportFullscreenFailure() {
    fullscreenFailure = true;
    markDegraded('fullscreen', true);
    renderView();
    announce(t.fullscreenFallback);
  }

  async function leaveFullscreen() {
    if (leavingFullscreen || document.fullscreenElement !== root) return;
    const version = fullscreenVersion;
    leavingFullscreen = true;
    try {
      await document.exitFullscreen();
    } catch {
      if (version === fullscreenVersion) reportFullscreenFailure();
    } finally {
      leavingFullscreen = false;
    }
  }

  function syncFullscreen() {
    if (document.fullscreenElement === root) {
      if (nativeFullscreen) return;
      if (pendingFullscreen !== fullscreenVersion) {
        void leaveFullscreen();
        return;
      }
      nativeFullscreen = true;
      fullscreenFailure = false;
      markDegraded('fullscreen', false);
      collapse();
    } else if (nativeFullscreen) {
      nativeFullscreen = false;
      renderView();
      if (!expanded) focusExit();
    }
  }

  async function toggleFullscreen() {
    if (nativeFullscreen) {
      await leaveFullscreen();
      return;
    }
    if (pendingFullscreen !== undefined) return;

    const version = ++fullscreenVersion;
    pendingFullscreen = version;
    renderView();
    try {
      await root.requestFullscreen();
      syncFullscreen();
      if (!nativeFullscreen && version === fullscreenVersion) reportFullscreenFailure();
    } catch {
      if (version === fullscreenVersion) reportFullscreenFailure();
    } finally {
      pendingFullscreen = undefined;
      renderView();
    }
  }

  function onExit() {
    if (settingsOpen) setSettings(false);
    else if (expanded) collapse();
    else if (nativeFullscreen) void leaveFullscreen();
    else if (pendingFullscreen !== undefined) fullscreenVersion++;
  }

  function onKey(event: KeyboardEvent) {
    if (event.isComposing || event.repeat || event.defaultPrevented) return;
    if (!expanded && event.target !== document.body && event.target !== document.documentElement &&
        (!(event.target instanceof Node) || !root.contains(event.target))) return;
    const key = [event.ctrlKey && 'Control', event.metaKey && 'Meta', event.altKey && 'Alt',
      event.shiftKey && 'Shift', event.key].filter(Boolean).join('+');
    const action = shortcuts[key];
    if (!triggers.has('keyboard')) return;
    if (action === 'settings') {
      event.preventDefault();
      setSettings(!settingsOpen);
    } else if (action === 'fullscreen') {
      event.preventDefault();
      void toggleFullscreen();
    } else if (action === 'exit') {
      event.preventDefault();
      onExit();
    } else if (action === 'execute') {
      if (event.target === input) {
        event.preventDefault();
        void execute('parse');
      } else if (event.target instanceof Node && el('GenerateGroup').contains(event.target)) {
        event.preventDefault();
        void execute('generate');
      } else if (event.target === exit || event.target === document.body) {
        event.preventDefault();
        reveal();
        input.focus();
      }
    }
  }

  input.addEventListener('input', invalidateSource);
  count.addEventListener('input', invalidateSource);
  fixedTime.addEventListener('input', invalidateSource);
  timeSource.addEventListener('change', () => {
    syncFixedField();
    invalidateSource();
  });
  parse.addEventListener('click', () => void execute('parse'));
  generate.addEventListener('click', () => void execute('generate'));
  el('Sample').addEventListener('click', () => {
    input.value = SORT_SAMPLE;
    invalidateSource();
    announce(t.sampleLoaded);
  });
  clear.addEventListener('click', () => {
    fullscreenVersion++;
    input.value = '';
    count.value = String(DEFAULT_COUNT);
    timeSource.value = 'current';
    fixedTime.value = '0';
    selectOrder.value = 'original';
    syncFixedField();
    settingsOpen = false;
    fullscreenFailure = false;
    markDegraded('fullscreen', false);
    renderView();
    invalidateSource();
    announce(t.cleared);
  });
  firstError.addEventListener('click', locateError);
  exit.addEventListener('click', event => {
    event.preventDefault();
    if (expanded && !pointerOnly) onExit();
    else {
      fullscreenVersion++;
      reveal();
      input.focus({ preventScroll: true });
    }
  });
  el('Collapse').addEventListener('click', collapse);
  settingsToggle.addEventListener('click', () => setSettings(!settingsOpen));
  fullscreenToggle.addEventListener('click', () => void toggleFullscreen());
  selectOrder.addEventListener('change', () => {
    clearExport();
    renderRows();
  });
  rows.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-line]');
    const record = records.find(({ line }) => String(line) === button?.dataset.line);
    if (!record) return;
    selected = record;
    clearExport();
    updateSelection();
  });
  copySelected.addEventListener('click', () => { if (selected) void copy(selected.id); });
  copyAll.addEventListener('click', () => void copy(serializeUlids(displayRecords(), 'txt')));
  manualText.addEventListener('copy', event => {
    if (!event.clipboardData || !manualSource.includes('\r\n')) return;
    // Textareas normalize CRLF in their displayed value. Copy the corresponding source span.
    const toSourceOffset = (offset: number) =>
      offset + (manualText.value.slice(0, offset).match(/\n/g)?.length ?? 0);
    const start = toSourceOffset(manualText.selectionStart);
    const end = toSourceOffset(manualText.selectionEnd);
    event.clipboardData.setData('text/plain', manualSource.slice(start, end));
    event.preventDefault();
  });
  downloadTxt.addEventListener('click', () => download('txt'));
  downloadCsv.addEventListener('click', () => download('csv'));
  document.addEventListener('keydown', onKey);
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('pointermove', event => {
    if (!triggers.has('pointer') || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
    hoveredControl = event.target instanceof Element && root.contains(event.target)
      ? event.target.closest('button, a, input, select, textarea') : null;
    // Keep the icon in place while the pointer is about to activate it.
    if (!expanded && hoveredControl === exit) return;
    reveal(true);
  });
  document.addEventListener('pointerout', event => {
    if (event.relatedTarget === null) {
      hoveredControl = null;
      scheduleHide();
    }
  });
  root.addEventListener('focusin', event => {
    if (suppressFocusReveal || !triggers.has('focus')) return;
    if (event.target !== exit) reveal();
    else scheduleHide();
  });
  root.addEventListener('focusout', () => queueMicrotask(scheduleHide));
  window.addEventListener('pagehide', () => {
    sourceVersion++;
    exportVersion++;
    fullscreenVersion++;
    clearTimeout(hideTimer);
    if (process === 'busy') setProcess(records.length ? 'success' : 'empty');
  });
  exit.setAttribute('aria-controls', 'ulidReveal');
  syncFixedField();
  renderView();
}

const root = document.querySelector<HTMLElement>(presentation.primary.root);
if (root) mount(root);
