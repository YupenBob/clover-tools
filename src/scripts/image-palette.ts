import presentation from '../../data/tool-presentation/image-palette.json';
import { COLOR_LIMITS, DEFAULT_COLOR_LIMIT, colorKey, quantifySamples, type PaletteResult } from '../lib/image-palette';
import type { Copy } from '../lib/image-palette-i18n';
import { canSample, encodePalette, exampleImage, openImage, sampleImage, type ExportFormat } from './image-palette-files';

type View = 'primary' | 'reveal' | 'settingsOpen' | 'degraded' | 'fullscreen';
type Phase = 'empty' | 'decoding' | 'extracting' | 'ready' | 'no-visible' | 'all-excluded' | 'error';
type Action = 'hex' | 'rgb' | 'lock' | 'exclude';
type ImportJob = { input: Blob | 'example'; revision: number };
const CORNER_PX = 48;
const nextTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function init(root: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#ip' + id)!;
  const copy: Copy = JSON.parse(get('CopyData').textContent!);
  const percent = new Intl.NumberFormat(root.lang, { style: 'percent', maximumFractionDigits: 1 });
  const integer = new Intl.NumberFormat(root.lang);
  const { autoHideMs, revealTriggers, shortcuts } = presentation.interaction;
  const exit = get<HTMLAnchorElement>('Exit');
  const file = get<HTMLInputElement>('File');
  const pick = get<HTMLButtonElement>('Pick');
  const extract = get<HTMLButtonElement>('Extract');
  const clear = get<HTMLButtonElement>('Clear');
  const preview = get<HTMLImageElement>('Preview');
  const rows = get('Colors');
  const format = get<HTMLSelectElement>('Format');
  const download = get<HTMLAnchorElement>('Download');
  const manual = get<HTMLInputElement>('Manual');
  const settingsToggle = get<HTMLButtonElement>('SettingsToggle');
  const limitField = get<HTMLSelectElement>('ColorLimit');
  const locked = new Set<number>();
  const exclusions: Set<number>[] = [];

  let canvasUnavailable = !canSample();
  let view: View = canvasUnavailable ? 'degraded' : 'primary';
  let mode: 'inline' | 'fullscreen' | 'fallback' = 'inline';
  let settingsFrom: View = view;
  let settingsFocus: HTMLElement | null = null;
  let tabbing = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let fullscreenRevision = 0;
  let fullscreenNotice = false;

  let phase: Phase = 'empty';
  let source: { url: string; samples: ReturnType<typeof sampleImage> } | null = null;
  let result: PaletteResult | null = null;
  let limit: number = DEFAULT_COLOR_LIMIT;
  let importRevision = 0;
  let resultRevision = 0;
  let exportRevision = 0;
  let copyRevision = 0;
  let reading = false;
  let pending: ImportJob | null = null;
  let downloadUrl: string | null = null;

  function announce(message: string) {
    get('Live').replaceChildren(message);
  }

  function message(id: string, value: string, error = false) {
    const node = get(id);
    node.hidden = !value;
    node.textContent = value;
    node.dataset.error = String(error);
  }

  function deferHide() {
    clearTimeout(hideTimer);
    if (view === 'reveal' && autoHideMs > 0) hideTimer = setTimeout(collapse, autoHideMs);
  }

  function show(next: View) {
    view = next === 'primary' || next === 'degraded'
      ? (canvasUnavailable ? 'degraded' : 'primary') : next;
    root.dataset.presentationMode = mode;
    root.dataset.presentationState = view;
    const expanded = view === 'reveal' || view === 'settingsOpen';
    get('Reveal').hidden = view !== 'reveal';
    get('Settings').hidden = view !== 'settingsOpen';
    exit.setAttribute('aria-controls', view === 'settingsOpen' ? 'ipSettings' : 'ipReveal');
    exit.setAttribute('aria-expanded', String(expanded));
    exit.setAttribute('aria-label', view === 'fullscreen' ? copy.exitFullscreen
      : view === 'settingsOpen' ? copy.closeSettings : expanded ? copy.hideControls : copy.showControls);
    root.querySelector<HTMLElement>('[data-ip-icon="open"]')!.hidden = expanded || view === 'fullscreen';
    root.querySelector<HTMLElement>('[data-ip-icon="close"]')!.hidden = !expanded && view !== 'fullscreen';
    settingsToggle.setAttribute('aria-expanded', String(view === 'settingsOpen'));
    deferHide();
  }

  function focusExit() {
    tabbing = false;
    exit.focus({ preventScroll: true });
  }

  function collapse() {
    show('primary');
    focusExit();
  }

  function toggleSettings(trigger?: HTMLElement) {
    if (view === 'fullscreen') return;
    if (view === 'settingsOpen') {
      show(settingsFrom);
      if (settingsFrom === 'reveal' && settingsFocus && settingsFocus !== exit) {
        settingsFocus.focus();
        if (document.activeElement !== settingsFocus) settingsToggle.focus();
      } else {
        focusExit();
      }
      settingsFocus = null;
      return;
    }
    settingsFrom = view;
    settingsFocus = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    show('settingsOpen');
    limitField.focus({ preventScroll: true });
  }

  function markDegraded() {
    root.toggleAttribute('data-presentation-degraded', canvasUnavailable || fullscreenNotice || !get('ManualField').hidden);
  }

  async function toggleFullscreen() {
    const revision = ++fullscreenRevision;
    if (view === 'fullscreen') {
      mode = 'inline';
      collapse();
      if (document.fullscreenElement === root) {
        try { await document.exitFullscreen(); } catch { /* The native Esc path is still available. */ }
      }
      return;
    }
    mode = 'fallback';
    show('fullscreen');
    focusExit();
    try {
      await root.requestFullscreen();
      if (revision !== fullscreenRevision) {
        if (!isFullscreen() && document.fullscreenElement === root) await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement !== root) throw new Error('Fullscreen is unavailable');
      mode = 'fullscreen';
      show('fullscreen');
    } catch {
      if (revision !== fullscreenRevision) return;
      fullscreenNotice = true;
      get('FullscreenNotice').hidden = false;
      markDegraded();
      announce(copy.fullscreenFallback);
    }
  }

  const isFullscreen = () => view === 'fullscreen';
  const isCompact = () => view === 'primary' || view === 'degraded';

  function closeOrToggle() {
    if (view === 'fullscreen') void toggleFullscreen();
    else if (view === 'settingsOpen') toggleSettings();
    else if (view === 'reveal') collapse();
    else show('reveal');
  }

  function setPhase(next: Phase, text = '', error = false) {
    phase = next;
    root.dataset.process = next;
    const busy = next === 'decoding' || next === 'extracting';
    get('Source').setAttribute('aria-busy', String(next === 'decoding'));
    get('Result').setAttribute('aria-busy', String(busy));
    extract.disabled = !source || busy;
    clear.disabled = next === 'empty';
    message('Status', text, error);
  }

  function canvasError() {
    releaseSource();
    canvasUnavailable = true;
    markDegraded();
    if (isCompact()) show('degraded');
    setPhase('error', copy.errorCanvas, true);
    announce(copy.errorCanvas);
  }

  function releaseSource() {
    preview.hidden = true;
    get('Workspace').hidden = true;
    preview.removeAttribute('src');
    if (source) URL.revokeObjectURL(source.url);
    source = null;
    get('Source').textContent = `${copy.sourceLabel} · ${copy.sourceEmpty}`;
  }

  function clearManual() {
    ++copyRevision;
    get('ManualField').hidden = true;
    manual.value = '';
    markDegraded();
  }

  function clearDownload() {
    ++exportRevision;
    download.removeAttribute('href');
    download.removeAttribute('download');
    download.setAttribute('aria-disabled', 'true');
    get('RetryExport').hidden = true;
    message('ExportStatus', '');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = null;
  }

  function prepareDownload() {
    const retryFocused = document.activeElement === get('RetryExport');
    clearDownload();
    if (retryFocused) format.focus();
    const snapshot = result;
    if (!snapshot || snapshot.status !== 'ready') return;
    const selected = format.value as ExportFormat;
    const revision = exportRevision;
    message('ExportStatus', copy.exporting);
    void (async () => {
      try {
        const blob = await encodePalette(snapshot, selected);
        if (revision !== exportRevision) return;
        downloadUrl = URL.createObjectURL(blob);
        download.href = downloadUrl;
        download.download = 'image-palette.' + selected;
        download.setAttribute('aria-disabled', 'false');
        message('ExportStatus', '');
      } catch {
        if (revision !== exportRevision) return;
        get('RetryExport').hidden = false;
        message('ExportStatus', copy.errorExport, true);
        announce(copy.errorExport);
      }
    })();
  }

  function renderResult() {
    const colors = result?.colors ?? [];
    get('Result').textContent = `${copy.resultLabel} · ${colors.map(color => color.hex).join(' ') || copy.resultEmpty}`;
    const chips = get('Chips');
    chips.replaceChildren(...colors.map(({ hex }) => {
      const chip = document.createElement('span');
      chip.style.backgroundColor = hex;
      return chip;
    }));
    chips.hidden = colors.length === 0;
    rows.replaceChildren(...colors.map(color => {
      const row = document.createElement('li');
      row.className = 'ip-row';
      row.dataset.hex = color.hex;
      const swatch = colorButton('hex', copy.copyHex, color.hex);
      swatch.className = 'ip-swatch';
      swatch.style.backgroundColor = color.hex;
      const body = document.createElement('div');
      const values = document.createElement('p');
      values.className = 'ip-values';
      for (const value of [color.hex, color.rgb]) {
        const text = document.createElement('span');
        text.textContent = value;
        values.append(text);
      }
      const meta = document.createElement('p');
      meta.className = 'ip-meta';
      meta.textContent = `${copy.share} ${percent.format(color.share)} · ${color.locked ? copy.locked : copy.unlocked}`;
      const actions = document.createElement('div');
      actions.className = 'ip-actions';
      const lock = colorButton('lock', color.locked ? copy.unlockColor : copy.lockColor, color.hex);
      lock.setAttribute('aria-pressed', String(color.locked));
      const exclude = colorButton('exclude', copy.excludeColor, color.hex);
      exclude.disabled = color.locked;
      actions.append(colorButton('rgb', copy.copyRgb, color.rgb), lock, exclude);
      body.append(values, meta, actions);
      row.append(swatch, body);
      return row;
    }));
    const stats = get('Stats');
    stats.hidden = !result;
    stats.textContent = result ? `${copy.samples} · ${integer.format(result.eligiblePixels)}` : '';
    get('History').hidden = !exclusions.length;
    for (const button of get('History').querySelectorAll<HTMLButtonElement>('button')) button.disabled = !result;
    limitField.value = String(limit);
    for (const option of limitField.options) option.disabled = Number(option.value) < locked.size;
    format.disabled = !colors.length;
  }

  function colorButton(action: Action, label: string, value: string) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = action;
    button.setAttribute('aria-label', `${label} ${value}`);
    if (action !== 'hex') {
      button.className = 'btn btn-secondary';
      button.textContent = label;
    }
    return button;
  }

  function invalidateResult() {
    ++resultRevision;
    result = null;
    clearManual();
    clearDownload();
    renderResult();
  }

  function recompute(focus?: { action: Action; hex: string }) {
    const snapshot = source;
    if (!snapshot) return;
    const shouldRestore = document.activeElement === get('Undo') || document.activeElement === get('Restore') || Boolean(focus);
    invalidateResult();
    const revision = resultRevision;
    setPhase('extracting', copy.extracting);
    void (async () => {
      await nextTask();
      if (revision !== resultRevision) return;
      const excluded = new Set<number>();
      for (const group of exclusions) for (const key of group) excluded.add(key);
      const next = quantifySamples(snapshot.samples, limit, locked, excluded);
      if (next.status === 'invalid-input' || next.status === 'invalid-locks') {
        canvasError();
        return;
      }
      result = next;
      const status = next.status === 'no-visible' ? copy.noVisiblePixels
        : next.status === 'all-excluded' ? copy.allExcluded : '';
      setPhase(next.status, status);
      renderResult();
      if (view === 'reveal' && shouldRestore
        && (document.activeElement === document.body || document.activeElement === get('Undo') || document.activeElement === get('Restore'))) {
        const replacement = focus && rows.querySelector<HTMLElement>(`[data-hex="${focus.hex}"] [data-action="${focus.action}"]`);
        const fallback = exclusions.length ? get('Undo') : rows.querySelector<HTMLElement>('button') ?? extract;
        (replacement || fallback).focus({ preventScroll: true });
      }
      announce(status || copy.ready);
      prepareDownload();
    })();
  }

  function invalidImport(reason: keyof Copy) {
    setPhase('error', copy[reason], true);
    announce(copy[reason]);
  }

  function resetImage() {
    ++importRevision;
    pending = null;
    locked.clear();
    exclusions.length = 0;
    releaseSource();
    invalidateResult();
  }

  function importImage(input: Blob | 'example' | 'multiple' | 'remoteDrop') {
    resetImage();
    if (input === 'multiple' || input === 'remoteDrop') {
      invalidImport(input);
      return;
    }
    pending = { input, revision: importRevision };
    setPhase('decoding', copy.decoding);
    void drainImports();
  }

  async function drainImports() {
    if (reading) return;
    reading = true;
    try {
      while (pending) {
        const job = pending;
        pending = null;
        await readImage(job);
      }
    } finally {
      reading = false;
    }
  }

  async function readImage({ input, revision }: ImportJob) {
    const current = () => revision === importRevision;
    let file: Blob;
    try {
      file = input === 'example' ? await exampleImage() : input;
    } catch {
      if (current()) {
        if (canSample()) invalidImport('errorInput');
        else canvasError();
      }
      return;
    }
    if (!current()) return;
    const opened = await openImage(file, current);
    if (!current() || !opened) {
      opened?.decoded?.release();
      return;
    }
    if (opened.error) {
      invalidImport(opened.error);
      return;
    }
    const { decoded, label, blob } = opened;
    try {
      setPhase('extracting', copy.extracting);
      await nextTask();
      if (!current()) return;
      const samples = sampleImage(decoded);
      const url = URL.createObjectURL(blob);
      source = { url, samples };
      preview.src = url;
      preview.hidden = false;
      get('Workspace').hidden = false;
      get('Source').textContent = `${copy.sourceLabel} · ${label} · ${decoded.width} × ${decoded.height} px`;
      canvasUnavailable = false;
      markDegraded();
      if (isCompact()) show('primary');
      recompute();
    } catch {
      if (current()) canvasError();
    } finally {
      decoded.release();
    }
  }

  async function copyValue(value: string) {
    clearManual();
    const revision = copyRevision;
    try {
      await navigator.clipboard.writeText(value);
      if (revision === copyRevision) announce(`${copy.copied} ${value}`);
    } catch {
      if (revision !== copyRevision) return;
      manual.value = value;
      get('ManualField').hidden = false;
      markDegraded();
      if (view === 'reveal') manual.focus();
      manual.select();
      announce(copy.manualCopy);
    }
  }

  exit.addEventListener('click', event => {
    event.preventDefault();
    closeOrToggle();
  });
  exit.addEventListener('focus', () => {
    if (tabbing && isCompact() && revealTriggers.includes('focus')) show('reveal');
  });
  exit.setAttribute('href', '#ipReveal');
  pick.addEventListener('click', () => file.click());
  get('Sample').addEventListener('click', () => importImage('example'));
  file.addEventListener('change', () => {
    const files = file.files;
    const input = files?.length === 1 ? files[0] : files?.length ? 'multiple' : null;
    file.value = '';
    if (input) importImage(input);
  });
  extract.addEventListener('click', () => {
    if (!extract.disabled) recompute();
  });
  clear.addEventListener('click', () => {
    limit = DEFAULT_COLOR_LIMIT;
    resetImage();
    format.value = 'png';
    setPhase('empty', canvasUnavailable ? copy.errorCanvas : '');
    pick.focus();
    announce(copy.cleared);
  });
  settingsToggle.addEventListener('click', () => toggleSettings(settingsToggle));
  get('SettingsClose').addEventListener('click', () => toggleSettings());
  get('Fullscreen').addEventListener('click', () => void toggleFullscreen());
  limitField.addEventListener('change', () => {
    const value = COLOR_LIMITS.find(option => option === Number(limitField.value) && option >= locked.size);
    if (value === undefined) {
      limitField.value = String(limit);
      return;
    }
    limit = value;
    if (source) recompute();
  });
  rows.addEventListener('click', event => {
    if (phase !== 'ready' || !result || !(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-action]');
    const hex = button?.closest<HTMLElement>('[data-hex]')?.dataset.hex;
    const color = result.colors.find(color => color.hex === hex);
    if (!button || !color || button.disabled) return;
    const action = button.dataset.action as Action;
    if (action === 'hex' || action === 'rgb') {
      void copyValue(color[action]);
      return;
    }
    const key = colorKey(color.hex);
    if (action === 'lock') {
      if (locked.has(key)) locked.delete(key);
      else locked.add(key);
    } else if (!color.locked) {
      const keys = result.assignments.get(key);
      if (keys) exclusions.push(keys);
    }
    recompute({ action, hex: color.hex });
  });
  get('Undo').addEventListener('click', () => {
    if (exclusions.pop()) recompute();
  });
  get('Restore').addEventListener('click', () => {
    exclusions.length = 0;
    recompute();
  });
  format.addEventListener('change', prepareDownload);
  get('RetryExport').addEventListener('click', prepareDownload);
  download.addEventListener('click', event => {
    if (!downloadUrl) {
      event.preventDefault();
      return;
    }
    if (!event.defaultPrevented) {
      message('ExportStatus', copy.downloadRequested);
      announce(copy.downloadRequested);
    }
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Tab' && !event.repeat) {
      tabbing = true;
      setTimeout(() => { tabbing = false; }, 0);
    }
    if (!revealTriggers.includes('keyboard')) return;
    const chord = [event.ctrlKey && 'Control', event.metaKey && 'Meta', event.altKey && 'Alt', event.shiftKey && 'Shift', event.key]
      .filter(Boolean).join('+');
    const action = shortcuts[chord as keyof typeof shortcuts];
    if (!action || (action === 'exit' && isCompact())) return;
    event.preventDefault();
    if (event.repeat) return;
    if (action === 'extract' && !extract.disabled) recompute();
    if (action === 'settings') toggleSettings();
    if (action === 'fullscreen') void toggleFullscreen();
    if (action === 'exit') closeOrToggle();
  });

  if (revealTriggers.includes('pointer')) {
    document.addEventListener('pointermove', event => {
      if (isCompact() && event.pointerType === 'mouse' && event.clientX >= 0 && event.clientY >= 0
        && event.clientX < CORNER_PX && event.clientY < CORNER_PX) show('reveal');
    });
  }
  root.addEventListener('pointerdown', deferHide);
  root.addEventListener('focusin', deferHide);

  const webDrop = (data: DataTransfer) => data.types.includes('text/uri-list') || data.types.includes('text/html');
  const imageDrop = (data: DataTransfer) => data.types.includes('Files') || webDrop(data);
  document.addEventListener('dragover', event => {
    if (event.dataTransfer && imageDrop(event.dataTransfer)) event.preventDefault();
  });
  document.addEventListener('drop', event => {
    const data = event.dataTransfer;
    if (!data || !imageDrop(data)) return;
    event.preventDefault();
    if (isFullscreen()) return;
    show('reveal');
    if (webDrop(data) || !data.files.length) importImage('remoteDrop');
    else importImage(data.files.length === 1 ? data.files[0] : 'multiple');
  });

  document.addEventListener('fullscreenchange', () => {
    if (mode === 'fullscreen' && document.fullscreenElement !== root) {
      ++fullscreenRevision;
      mode = 'inline';
      collapse();
    }
  });
  window.addEventListener('pagehide', () => {
    ++fullscreenRevision;
    settingsFocus = null;
    fullscreenNotice = false;
    get('FullscreenNotice').hidden = true;
    markDegraded();
    limit = DEFAULT_COLOR_LIMIT;
    resetImage();
    format.value = 'png';
    get('Live').textContent = '';
    mode = 'inline';
    setPhase('empty', canvasUnavailable ? copy.errorCanvas : '');
    show('primary');
  });

  markDegraded();
  const showSettings = presentation.interaction.settingsInitiallyOpen;
  show(showSettings ? 'settingsOpen' : view);
  if (canvasUnavailable) invalidImport('errorCanvas');
  renderResult();
}

const root = document.querySelector<HTMLElement>(presentation.primary.root);
if (root) init(root);
