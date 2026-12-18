import presentation from '../../data/tool-presentation/image-to-ascii.json';
import {
  DEFAULT_OPTIONS, NUMBER_FIELDS, validateOptions, planAsciiDimensions, convertPixelsToAscii,
  serializePlain, serializeAnsi, colorRuns, type NumberField, type AsciiOptions, type AsciiResult, type SamplePixels,
} from '../lib/image-to-ascii';
import type { ImageToAsciiCopy } from '../lib/image-to-ascii-i18n';
import { canvasAvailable, readLocalImage, sampleImage, exampleFile, releaseCanvas, type FileIssue, type Source } from './image-to-ascii-files';

type View = 'primary' | 'reveal' | 'settingsOpen' | 'degraded' | 'fullscreen';
type Phase = 'empty' | 'loading' | 'processing' | 'ready' | 'error';
type Issue = FileIssue | 'multipleFiles' | 'remoteDrop' | 'errorInput';
type ReturnView = { view: View; focus: HTMLElement | null };
const nextTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const fields = Object.keys(NUMBER_FIELDS) as NumberField[];

function init(root: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#ia' + id)!;
  const t: ImageToAsciiCopy = JSON.parse(get('CopyData').textContent!);
  const exit = get<HTMLAnchorElement>('Exit');
  const file = get<HTMLInputElement>('File');
  const pick = get<HTMLButtonElement>('Pick');
  const reveal = get('Reveal');
  const art = get('Art');
  const settings = get('Settings');
  const number = (field: NumberField) => get<HTMLInputElement>('-' + field);
  const range = (field: NumberField) => get<HTMLInputElement>('-' + field + '-range');
  const select = (id: string) => get<HTMLSelectElement>(id);
  const custom = get<HTMLTextAreaElement>('CustomCharset');
  const checkbox = (id: string) => get<HTMLInputElement>(id);
  const btn = (id: string) => get<HTMLButtonElement>(id);
  const { shortcuts, revealTriggers, autoHideMs } = presentation.interaction;
  const actions = shortcuts as Record<string, string | undefined>;

  let noCanvas = !canvasAvailable();
  let view: View = 'primary';
  let mode: 'inline' | 'fullscreen' | 'fallback' = 'inline';
  let settingsFrom: ReturnView | null = null;
  let fullscreenFrom: ReturnView | null = null;
  let fullscreenRevision = 0;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let phase: Phase = noCanvas ? 'error' : 'empty';
  let issue: Issue | null = noCanvas ? 'errorCanvas' : null;
  let source: Source | null = null;
  let result: AsciiResult | null = null;
  let sampled: SamplePixels | null = null;
  let plain = '';
  let ansi = '';
  let importRevision = 0;
  let conversionRevision = 0;
  let copyRevision = 0;
  let pending: { input: File | 'sample'; revision: number } | null = null;
  let reading = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const downloads = new Set<string>();

  const active = () => document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const compact = () => view === 'primary' || view === 'degraded';
  const expanded = () => view === 'reveal' || view === 'settingsOpen';
  const announce = (message: string) => { get('Live').textContent = message; };
  const size = (width: number, height: number) => `${width} × ${height}`;
  const message = (id: string, text: string, error = false) => {
    const node = get(id);
    node.textContent = text;
    node.hidden = !text;
    node.dataset.error = String(error);
  };

  function options(): AsciiOptions {
    return {
      width: number('width').valueAsNumber, cellAspect: number('cellAspect').valueAsNumber,
      brightness: number('brightness').valueAsNumber, contrast: number('contrast').valueAsNumber,
      charset: select('Charset').value as AsciiOptions['charset'], customCharset: custom.value,
      background: select('Background').value as AsciiOptions['background'],
      invert: checkbox('Invert').checked, dither: checkbox('Dither').checked, ansiColor: checkbox('AnsiColor').checked,
    };
  }

  function updateDegraded() {
    root.toggleAttribute('data-presentation-degraded', noCanvas || Boolean(issue)
      || !get('FullscreenNotice').hidden || !get('CopyFallback').hidden || get('ExportStatus').dataset.error === 'true');
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    if (autoHideMs > 0 && view === 'reveal' && !root.contains(active()) && phase !== 'loading' && phase !== 'processing') {
      hideTimer = setTimeout(collapse, autoHideMs);
    }
  }

  function show(next: View) {
    view = next === 'primary' || next === 'degraded' ? (noCanvas ? 'degraded' : 'primary') : next;
    root.dataset.presentationState = view;
    root.dataset.presentationMode = mode;
    reveal.hidden = view !== 'reveal';
    settings.hidden = view !== 'settingsOpen';
    get('Preview').hidden = !expanded();
    get('Exports').hidden = !expanded();
    get('Help').hidden = view !== 'reveal';
    exit.setAttribute('aria-expanded', String(expanded()));
    exit.setAttribute('aria-controls', view === 'settingsOpen' ? 'iaSettings' : 'iaReveal');
    exit.setAttribute('aria-label', view === 'fullscreen' ? t.exitFullscreen
      : view === 'settingsOpen' ? t.closeSettings : expanded() ? t.hideControls : t.showControls);
    root.querySelector<HTMLElement>('[data-icon="open"]')!.hidden = expanded() || view === 'fullscreen';
    root.querySelector<HTMLElement>('[data-icon="close"]')!.hidden = compact();
    btn('SettingsToggle').setAttribute('aria-expanded', String(view === 'settingsOpen'));
    renderSummary();
    scheduleHide();
  }

  function collapse() {
    show('primary');
    exit.focus({ preventScroll: true });
  }

  function restore(previous: ReturnView) {
    show(previous.view);
    previous.focus?.focus({ preventScroll: true });
    if (!previous.focus || active() !== previous.focus) exit.focus({ preventScroll: true });
  }

  function toggleSettings(trigger = active()) {
    if (view === 'fullscreen') return;
    if (settingsFrom) {
      const previous = settingsFrom;
      settingsFrom = null;
      restore(previous);
    } else {
      settingsFrom = { view, focus: trigger };
      show('settingsOpen');
      number('width').focus({ preventScroll: true });
    }
  }

  function leaveFullscreen() {
    ++fullscreenRevision;
    mode = 'inline';
    const previous = fullscreenFrom;
    fullscreenFrom = null;
    if (previous) restore(previous);
    else collapse();
    if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => {
      get('FullscreenNotice').hidden = false;
      updateDegraded();
      announce(t.fullscreenFallback);
    });
  }

  async function toggleFullscreen(trigger = active()) {
    if (view === 'fullscreen') return leaveFullscreen();
    const revision = ++fullscreenRevision;
    fullscreenFrom = { view, focus: trigger };
    mode = 'fallback';
    show('fullscreen');
    exit.focus({ preventScroll: true });
    try {
      await root.requestFullscreen();
      if (revision !== fullscreenRevision) {
        if (root.dataset.presentationState !== 'fullscreen' && document.fullscreenElement === root) await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement !== root) throw new Error('Fullscreen unavailable');
      mode = 'fullscreen';
      get('FullscreenNotice').hidden = true;
      show('fullscreen');
    } catch {
      if (revision !== fullscreenRevision) return;
      get('FullscreenNotice').hidden = false;
      announce(t.fullscreenFallback);
    }
    updateDegraded();
  }

  function toggleView() {
    if (view === 'fullscreen') leaveFullscreen();
    else if (view === 'settingsOpen') toggleSettings();
    else if (view === 'reveal') collapse();
    else show('reveal');
  }

  function renderSummary() {
    const sourceText = source ? `${source.format} · ${size(source.original.width, source.original.height)} px`
      : phase === 'loading' ? t.sourceLoading : phase === 'error' && issue !== 'errorInput' ? t.sourceError : t.sourceEmpty;
    get('Source').textContent = `${t.sourceLabel} · ${sourceText}`;
    const resultText = result
      ? size(result.columns, result.rows) + (expanded() ? '' : '\n' + plain)
      : phase === 'loading' || phase === 'processing' ? t.processing : phase === 'error' ? t.resultError : t.resultEmpty;
    get('Result').textContent = 'ASCII · ' + resultText;
  }

  function render() {
    root.dataset.process = phase;
    renderSummary();
    get('Source').setAttribute('aria-busy', String(phase === 'loading'));
    get('Result').setAttribute('aria-busy', String(phase === 'loading' || phase === 'processing'));
    get('Metadata').hidden = !source;
    if (source) {
      get('Filename').textContent = source.name;
      get('FileSize').textContent = source.bytes.toLocaleString(root.lang) + ' B';
      get('Sampling').textContent = size(source.canvas.width, source.canvas.height) + ' px';
    } else {
      for (const id of ['Filename', 'FileSize', 'Sampling']) get(id).textContent = '';
    }
    const status = issue ? t[issue] : phase === 'loading' ? t.sourceLoading : phase === 'processing' ? t.processing : '';
    message('Status', status, Boolean(issue));
    message('SettingsStatus', status, Boolean(issue));
    get('Reduced').hidden = !result?.reduced;
    art.hidden = !result;
    for (const id of ['CopyPlain', 'DownloadPlain', 'CopyAnsi', 'DownloadAnsi']) {
      const isAnsi = id.endsWith('Ansi');
      btn(id).hidden = isAnsi && !checkbox('AnsiColor').checked;
      btn(id).disabled = !result || (isAnsi && !checkbox('AnsiColor').checked);
    }
    const current = options();
    btn('Clear').disabled = phase === 'empty' && Object.keys(DEFAULT_OPTIONS).every(key =>
      current[key as keyof AsciiOptions] === DEFAULT_OPTIONS[key as keyof AsciiOptions]);
    updateDegraded();
  }

  function resetExport() {
    ++copyRevision;
    get('CopyFallback').hidden = true;
    get<HTMLTextAreaElement>('CopyValue').value = '';
    message('ExportStatus', '');
    for (const url of downloads) URL.revokeObjectURL(url);
    downloads.clear();
  }

  function invalidate() {
    ++conversionRevision;
    clearTimeout(timer);
    result = null;
    plain = ansi = '';
    art.replaceChildren();
    resetExport();
  }

  function releaseSource() {
    if (source) releaseCanvas(source.canvas);
    source = sampled = null;
  }

  function failInput(error: Issue) {
    ++importRevision;
    pending = null;
    invalidate();
    releaseSource();
    issue = error;
    phase = 'error';
    if (error === 'errorCanvas') {
      noCanvas = true;
      if (compact()) show('degraded');
    }
    render();
    announce(t[error]);
  }

  function fieldErrors(errors: (keyof AsciiOptions)[]) {
    get('CustomField').hidden = select('Charset').value !== 'custom';
    for (const field of fields) {
      const invalid = errors.includes(field);
      get('-' + field + '-error').hidden = !invalid;
      number(field).setAttribute('aria-invalid', String(invalid));
    }
    custom.setAttribute('aria-invalid', String(errors.includes('customCharset')));
    get('CharsetError').hidden = !errors.includes('customCharset');
  }

  async function paint(next: AsciiResult, revision: number, current: AsciiOptions) {
    art.dataset.background = current.background;
    if (!current.ansiColor) {
      art.textContent = serializePlain(next.characters);
      return;
    }
    const fragment = document.createDocumentFragment();
    for (let row = 0; row < next.rows; row++) {
      if (row) fragment.append('\n');
      for (const run of colorRuns(next.characters[row], next.colors[row])) {
        const span = document.createElement('span');
        span.style.color = 'rgb(' + run.color.replaceAll(';', ',') + ')';
        span.textContent = run.text;
        fragment.append(span);
      }
      if (row % 12 === 11) {
        await nextTask();
        if (revision !== conversionRevision) return;
      }
    }
    if (revision === conversionRevision) art.replaceChildren(fragment);
  }

  async function convert(revision: number, current: AsciiOptions) {
    if (!source || revision !== conversionRevision) return;
    try {
      const dimensions = planAsciiDimensions(source.original.width, source.original.height, current.width, current.cellAspect);
      if (!dimensions) return failInput('errorInput');
      if (!sampled || sampled.width !== dimensions.columns * 2 || sampled.height !== dimensions.rows * 2) {
        sampled = sampleImage(source, dimensions);
      }
      const next = convertPixelsToAscii(sampled, dimensions, current);
      if (!next) return failInput('errorInput');
      await paint(next, revision, current);
      if (revision !== conversionRevision) return;
      result = next;
      plain = serializePlain(next.characters);
      ansi = current.ansiColor ? serializeAnsi(next.characters, next.colors) : '';
      phase = 'ready';
      noCanvas = false;
      if (view === 'degraded') show('primary');
      render();
      announce(t.ready);
    } catch {
      if (revision === conversionRevision) failInput('errorCanvas');
    }
  }

  function recalculate(delay = 100) {
    invalidate();
    const current = options();
    const validated = validateOptions(current);
    fieldErrors(validated.ok ? [] : validated.errors);
    if (!validated.ok) {
      if (phase !== 'loading') {
        phase = 'error';
        issue = 'errorInput';
      }
      render();
      announce(t.errorInput);
      return;
    }
    root.style.setProperty('--ia-line-height', `${1 / current.cellAspect}ch`);
    if (!source) {
      if (issue === 'errorInput') {
        issue = null;
        phase = 'empty';
      }
      render();
      return;
    }
    issue = null;
    phase = 'processing';
    render();
    const revision = conversionRevision;
    timer = setTimeout(() => void convert(revision, current), delay);
  }

  async function readPending() {
    if (reading || !pending) return;
    const job = pending;
    pending = null;
    reading = true;
    const current = () => job.revision === importRevision;
    try {
      await nextTask();
      if (!current()) return;
      const input = job.input === 'sample' ? await exampleFile() : job.input;
      if (!current()) return;
      const loaded = await readLocalImage(input, current);
      if (!current()) {
        if (loaded && typeof loaded !== 'string') releaseCanvas(loaded.canvas);
        return;
      }
      if (typeof loaded === 'string') failInput(loaded);
      else if (loaded) {
        source = loaded;
        phase = 'processing';
        recalculate(0);
      }
    } catch {
      if (current()) failInput(job.input === 'sample' ? 'errorCanvas' : 'damagedFile');
    } finally {
      reading = false;
      void readPending();
    }
  }

  function importImage(input: File | 'sample') {
    pending = { input, revision: ++importRevision };
    invalidate();
    releaseSource();
    issue = null;
    phase = 'loading';
    render();
    announce(t.sourceLoading);
    void readPending();
  }

  function resetOptions() {
    for (const field of fields) number(field).value = range(field).value = String(DEFAULT_OPTIONS[field]);
    select('Charset').value = DEFAULT_OPTIONS.charset;
    custom.value = DEFAULT_OPTIONS.customCharset;
    select('Background').value = DEFAULT_OPTIONS.background;
    for (const id of ['Invert', 'Dither', 'AnsiColor']) checkbox(id).checked = false;
    root.style.setProperty('--ia-line-height', `${1 / DEFAULT_OPTIONS.cellAspect}ch`);
    fieldErrors([]);
  }

  function clearAll() {
    ++importRevision;
    pending = null;
    invalidate();
    releaseSource();
    resetOptions();
    file.value = '';
    issue = noCanvas ? 'errorCanvas' : null;
    phase = 'empty';
    render();
    pick.focus({ preventScroll: true });
    announce(t.cleared);
  }

  async function copyText(colored: boolean) {
    if (!result) return;
    const text = colored ? ansi : plain;
    const revision = ++copyRevision;
    try {
      await navigator.clipboard.writeText(text);
      if (revision !== copyRevision) return;
      get('CopyFallback').hidden = true;
      get<HTMLTextAreaElement>('CopyValue').value = '';
      message('ExportStatus', t.copied);
      announce(t.copied);
    } catch {
      if (revision !== copyRevision) return;
      const fallback = get<HTMLTextAreaElement>('CopyValue');
      fallback.value = text;
      get('CopyFallback').hidden = false;
      if (expanded()) { fallback.focus(); fallback.select(); }
      announce(t.manualCopy);
    }
    updateDegraded();
  }

  function download(colored: boolean) {
    if (!result) return;
    let url: string | undefined;
    try {
      url = URL.createObjectURL(new Blob([colored ? ansi : plain], { type: 'text/plain;charset=utf-8' }));
      downloads.add(url);
      const link = document.createElement('a');
      link.href = url;
      link.download = colored ? 'image-to-ascii-ansi.txt' : 'image-to-ascii.txt';
      link.click();
      const resource = url;
      setTimeout(() => {
        URL.revokeObjectURL(resource);
        downloads.delete(resource);
      }, 1000);
      message('ExportStatus', '');
    } catch {
      if (url) { URL.revokeObjectURL(url); downloads.delete(url); }
      message('ExportStatus', t.downloadError, true);
      announce(t.downloadError);
    }
    updateDegraded();
  }

  const on = (id: string, event: string, callback: EventListener) => get(id).addEventListener(event, callback);
  exit.addEventListener('click', event => { event.preventDefault(); toggleView(); });
  document.addEventListener('fullscreenchange', () => {
    if (mode === 'fullscreen' && document.fullscreenElement !== root) leaveFullscreen();
  });
  document.addEventListener('pointermove', event => {
    if (compact() && revealTriggers.includes('pointer') && event.pointerType !== 'touch'
      && matchMedia('(any-pointer: fine)').matches && event.clientX < 48 && event.clientY < 48) show('reveal');
    else scheduleHide();
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
    const key = `${event.ctrlKey ? 'Control+' : ''}${event.metaKey ? 'Meta+' : ''}${event.key}`;
    const action = actions[key];
    if (action === 'settings' && !event.repeat) {
      event.preventDefault();
      toggleSettings();
    } else if (action === 'fullscreen' && !event.repeat) {
      event.preventDefault();
      void toggleFullscreen();
    } else if (action === 'exit' && !compact()) {
      event.preventDefault();
      toggleView();
    } else if (action === 'convert') {
      event.preventDefault();
      recalculate(0);
    }
  });
  on('SettingsToggle', 'click', () => toggleSettings(btn('SettingsToggle')));
  on('SettingsClose', 'click', () => toggleSettings());
  on('Fullscreen', 'click', () => void toggleFullscreen(btn('Fullscreen')));
  on('Pick', 'click', () => file.click());
  on('Sample', 'click', () => importImage('sample'));
  on('Clear', 'click', clearAll);
  on('Restore', 'click', () => { resetOptions(); recalculate(0); });
  file.addEventListener('change', () => {
    const files = Array.from(file.files ?? []);
    file.value = '';
    if (files.length === 1) importImage(files[0]);
    else if (files.length > 1) failInput('multipleFiles');
  });
  reveal.addEventListener('dragover', event => { event.preventDefault(); reveal.dataset.dragging = ''; });
  reveal.addEventListener('dragleave', event => {
    if (!(event.relatedTarget instanceof Node) || !reveal.contains(event.relatedTarget)) delete reveal.dataset.dragging;
  });
  reveal.addEventListener('drop', event => {
    event.preventDefault();
    delete reveal.dataset.dragging;
    const transfer = event.dataTransfer;
    const files = Array.from(transfer?.files ?? []);
    const remote = transfer?.getData('text/uri-list').split(/\r?\n/)
      .some(line => /^[a-z][a-z0-9+.-]*:/i.test(line) && !/^file:/i.test(line));
    if (remote) failInput('remoteDrop');
    else if (files.length === 1) importImage(files[0]);
    else failInput(files.length > 1 ? 'multipleFiles' : 'remoteDrop');
  });
  // Prevent browser navigation when a file or URL misses the drop area.
  window.addEventListener('dragover', event => event.preventDefault());
  window.addEventListener('drop', event => event.preventDefault());
  for (const field of fields) {
    number(field).addEventListener('input', () => {
      if (number(field).validity.valid && Number.isFinite(number(field).valueAsNumber)) range(field).value = number(field).value;
      recalculate();
    });
    range(field).addEventListener('input', () => {
      number(field).value = range(field).value;
      recalculate();
    });
  }
  for (const id of ['Charset', 'Background', 'Invert', 'Dither', 'AnsiColor']) on(id, 'change', () => recalculate());
  on('CustomCharset', 'input', () => recalculate());
  on('CopyPlain', 'click', () => void copyText(false));
  on('CopyAnsi', 'click', () => void copyText(true));
  on('DownloadPlain', 'click', () => download(false));
  on('DownloadAnsi', 'click', () => download(true));
  window.addEventListener('pagehide', event => {
    resetExport();
    if (!event.persisted) {
      ++importRevision;
      pending = null;
      invalidate();
      releaseSource();
    }
  });

  resetOptions();
  render();
  show('primary');
  if (noCanvas) announce(t.errorCanvas);
}

const root = document.querySelector<HTMLElement>('#imageToAscii');
if (root) init(root);
