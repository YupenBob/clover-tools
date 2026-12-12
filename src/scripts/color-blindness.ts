import presentation from '../../data/tool-presentation/color-blindness.json';
import {
  DEFAULT_BACKDROP, DEFAULT_MODE, SWATCH_SIZE, clientPoint, createSimulation, describeRatio,
  hexOf, luminanceRatio, normalizeHex, parseCoordinate, samplePoint, simulateImage, simulateRgb, solidBands,
  type Backdrop, type ColorPair, type ExportFormat, type ImageResult, type Mode, type Point,
} from '../lib/color-blindness';
import type { ColorBlindnessCopy } from '../lib/color-blindness-i18n';
import { canvasAvailable, encodePng, exampleSource, paint, readLocalImage, releaseCanvas, type FileIssue, type Source } from './color-blindness-files';

type View = 'primary' | 'reveal' | 'settingsOpen' | 'degraded' | 'fullscreen';
type Phase = 'empty' | 'loading' | 'processing' | 'ready' | 'failed';
type InputMode = 'image' | 'manual';
type Letter = 'A' | 'B';
type Axis = 'X' | 'Y';
type Draft = { point: Point | null; raw: Record<Axis, string>; touched: Record<Axis, boolean> };
type ImportJob = { input: File | 'example'; revision: number };
type Issue = FileIssue | 'multipleFiles' | 'remoteDrop';
type ReturnView = { view: View; focus: HTMLElement | null };

const CORNER_SIZE = 48;
const PIXELS_PER_BATCH = 24_576;
const nextTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const letters = ['A', 'B'] as const;
const axes = ['X', 'Y'] as const;
const sides = ['Original', 'Simulated'] as const;
const emptyDraft = (): Draft => ({ point: null, raw: { X: '', Y: '' }, touched: { X: false, Y: false } });

function init(root: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#cb' + id)!;
  const copy: ColorBlindnessCopy = JSON.parse(get('CopyData').textContent!);
  const exit = get<HTMLAnchorElement>('Exit');
  const file = get<HTMLInputElement>('File');
  const pick = get<HTMLButtonElement>('Pick');
  const sample = get<HTMLButtonElement>('Sample');
  const settingsToggle = get<HTMLButtonElement>('SettingsToggle');
  const download = get<HTMLAnchorElement>('Download');
  const prepare = get<HTMLButtonElement>('Prepare');
  const format = get<HTMLSelectElement>('ExportFormat');
  const backdropFields = get<HTMLFieldSetElement>('Backdrop');
  const reveal = get('Reveal');
  const original = get<HTMLCanvasElement>('OriginalCanvas');
  const simulated = get<HTMLCanvasElement>('SimulatedCanvas');
  const hexInputs = { A: get<HTMLInputElement>('HexA'), B: get<HTMLInputElement>('HexB') };
  const coords = { X: get<HTMLInputElement>('CoordX'), Y: get<HTMLInputElement>('CoordY') };
  const manualTouched = { A: false, B: false };
  const drafts = { A: emptyDraft(), B: emptyDraft() };
  const { autoHideMs, revealTriggers, shortcuts } = presentation.interaction;
  const shortcut = shortcuts as Record<string, string | undefined>;

  let noCanvas = !canvasAvailable();
  const noEncoder = typeof HTMLCanvasElement.prototype.toBlob !== 'function';
  let view: View = 'primary';
  let viewMode: 'inline' | 'fullscreen' | 'fallback' = 'inline';
  let settingsFrom: ReturnView | null = null;
  let fullscreenFrom: ReturnView | null = null;
  let fullscreenRevision = 0;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  let inputMode: InputMode = 'image';
  let mode: Mode = DEFAULT_MODE;
  let backdrop: Backdrop = DEFAULT_BACKDROP;
  let selected: Letter = 'A';
  let phase: Phase = 'empty';
  let issue: Issue | null = null;
  let source: Source | null = null;
  let filename = '';
  let result: ImageResult | null = null;
  let reading = false;
  let pending: ImportJob | null = null;
  let importRevision = 0;
  let resultRevision = 0;
  let exportRevision = 0;
  let copyRevision = 0;
  let encoding = false;
  let downloadUrl: string | null = null;
  let encodeOperationSequence = 0;

  const isCompact = () => view === 'primary' || view === 'degraded';
  const isFullscreen = () => view === 'fullscreen';
  const isBusy = () => phase === 'loading' || phase === 'processing';
  const active = () => {
    const element = document.activeElement;
    return element instanceof HTMLElement && element !== document.body ? element : null;
  };
  const focusExit = () => exit.focus({ preventScroll: true });
  const announce = (message: string) => get('Live').replaceChildren(message);
  const copyText = (key: keyof ColorBlindnessCopy, param: string, value: string) => copy[key].replace(`{${param}}`, value);
  const sizeText = (size: { width: number; height: number }) => `${size.width} × ${size.height} px`;

  function message(id: string, value: string, error = false) {
    const node = get(id);
    node.hidden = !value;
    node.textContent = value;
    node.dataset.error = String(error);
  }

  function updateDegraded() {
    root.toggleAttribute('data-presentation-degraded',
      noCanvas || noEncoder || issue !== null || !get('FullscreenNotice').hidden || !get('CopyFallback').hidden
      || get('ExportStatus').dataset.error === 'true');
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    if (view === 'reveal' && autoHideMs > 0 && !reveal.contains(active())) hideTimer = setTimeout(collapse, autoHideMs);
  }

  function show(next: View) {
    view = next === 'primary' || next === 'degraded' ? (noCanvas ? 'degraded' : 'primary') : next;
    root.dataset.presentationState = view;
    root.dataset.presentationMode = viewMode;
    reveal.hidden = view !== 'reveal';
    get('Settings').hidden = view !== 'settingsOpen';
    const expanded = view === 'reveal' || view === 'settingsOpen';
    exit.setAttribute('aria-expanded', String(expanded));
    exit.setAttribute('aria-controls', view === 'settingsOpen' ? 'cbSettings' : 'cbReveal');
    exit.setAttribute('aria-label', view === 'fullscreen' ? copy.exitFullscreen
      : view === 'settingsOpen' ? copy.closeSettings : expanded ? copy.hideControls : copy.showControls);
    root.querySelector<HTMLElement>('[data-cb-icon="open"]')!.hidden = expanded || view === 'fullscreen';
    root.querySelector<HTMLElement>('[data-cb-icon="close"]')!.hidden = !expanded && view !== 'fullscreen';
    settingsToggle.setAttribute('aria-expanded', String(view === 'settingsOpen'));
    scheduleHide();
  }

  function collapse() {
    show('primary');
    focusExit();
  }

  function restore({ view: previous, focus }: ReturnView, fallback: HTMLElement = exit) {
    show(previous);
    focus?.focus({ preventScroll: true });
    if (!focus || active() !== focus) fallback.focus({ preventScroll: true });
  }

  function toggleSettings(trigger = active()) {
    if (isFullscreen()) return;
    if (settingsFrom) {
      const previous = settingsFrom;
      settingsFrom = null;
      restore(previous, previous.view === 'reveal' ? settingsToggle : exit);
      return;
    }
    settingsFrom = { view, focus: trigger };
    show('settingsOpen');
    const focused = noCanvas ? get('SettingsClose') : get(`Backdrop-${backdrop}`);
    focused.focus({ preventScroll: true });
  }

  function leaveFullscreen() {
    ++fullscreenRevision;
    viewMode = 'inline';
    if (fullscreenFrom) restore(fullscreenFrom);
    else collapse();
    fullscreenFrom = null;
    if (document.fullscreenElement === root) void exitNativeFullscreen();
  }

  async function exitNativeFullscreen() {
    try {
      await document.exitFullscreen();
    } catch {
      get('FullscreenNotice').hidden = false;
      updateDegraded();
      announce(copy.fullscreenFallback);
    }
  }

  async function toggleFullscreen(trigger = active()) {
    if (isFullscreen()) {
      leaveFullscreen();
      return;
    }
    const revision = ++fullscreenRevision;
    fullscreenFrom = { view, focus: trigger };
    viewMode = 'fallback';
    show('fullscreen');
    focusExit();
    try {
      await root.requestFullscreen();
      if (revision !== fullscreenRevision) {
        if (!isFullscreen() && document.fullscreenElement === root) await exitNativeFullscreen();
        return;
      }
      if (document.fullscreenElement !== root) throw new Error('Fullscreen unavailable');
      viewMode = 'fullscreen';
      get('FullscreenNotice').hidden = true;
      updateDegraded();
      show('fullscreen');
    } catch {
      if (revision !== fullscreenRevision) return;
      get('FullscreenNotice').hidden = false;
      updateDegraded();
      announce(copy.fullscreenFallback);
    }
  }

  function toggleView() {
    if (isFullscreen()) leaveFullscreen();
    else if (view === 'settingsOpen') toggleSettings();
    else if (view === 'reveal') collapse();
    else show('reveal');
  }

  function fieldError(field: HTMLInputElement, id: string, error: string) {
    if (error) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
    message(id, error, true);
  }

  function closeCopyFallback() {
    ++copyRevision;
    get('CopyFallback').hidden = true;
    get<HTMLInputElement>('CopyValue').value = '';
    updateDegraded();
  }

  function invalidateExport() {
    const focusedDownload = active() === download;
    ++exportRevision;
    encoding = false;
    download.hidden = true;
    download.removeAttribute('href');
    download.removeAttribute('download');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = null;
    message('ExportStatus', '');
    updateDegraded();
    if (focusedDownload) (prepare.disabled ? exit : prepare).focus({ preventScroll: true });
  }

  function clearImageResult() {
    ++resultRevision;
    result = null;
    const hiddenFocus = get('ImageResults').contains(active());
    get('ImageResults').hidden = true;
    releaseCanvas(original);
    releaseCanvas(simulated);
    if (hiddenFocus) get(`Mode-${mode}`).focus({ preventScroll: true });
  }

  function manualPair(letter: Letter): ColorPair | null {
    const parsed = normalizeHex(hexInputs[letter].value);
    return parsed.ok ? { original: parsed.rgb, simulated: simulateRgb(parsed.rgb, mode) } : null;
  }

  function currentPair(letter: Letter): ColorPair | null {
    if (inputMode === 'manual') return manualPair(letter);
    const point = drafts[letter].point;
    return point && result ? samplePoint(result, point) : null;
  }

  function coordinateError(axis: Axis, draft: Draft) {
    if (!result || !draft.touched[axis]) return '';
    const raw = draft.raw[axis];
    if (!raw.trim()) return copy.coordinateEmpty;
    if (!/^\d+$/.test(raw.trim())) return copy.coordinateInvalid;
    const limit = axis === 'X' ? result.width : result.height;
    return parseCoordinate(raw, limit) === null ? copyText('coordinateRange', 'max', String(limit - 1)) : '';
  }

  function renderCoordinates() {
    const draft = drafts[selected];
    get<HTMLInputElement>(`Point${selected}`).checked = true;
    for (const axis of axes) {
      coords[axis].value = draft.raw[axis];
      fieldError(coords[axis], `Coord${axis}Error`, coordinateError(axis, draft));
    }
  }

  function renderMarkers() {
    if (!result) return;
    const a = drafts.A.point;
    const b = drafts.B.point;
    const overlap = a && b && a.x === b.x && a.y === b.y;
    for (const marker of root.querySelectorAll<HTMLElement>('.cb-marker')) {
      const point = drafts[marker.dataset.point as Letter].point;
      marker.hidden = !point;
      marker.dataset.overlap = String(Boolean(overlap));
      if (point) {
        marker.style.left = `${(point.x + 0.5) / result.width * 100}%`;
        marker.style.top = `${(point.y + 0.5) / result.height * 100}%`;
      }
    }
  }

  function renderPair(letter: Letter, pair: ColorPair | null) {
    const point = inputMode === 'image' ? drafts[letter].point : null;
    get(`ReadingPoint${letter}`).textContent = pair && point ? `(${point.x}, ${point.y})` : '';
    const empty = get(`ReadingEmpty${letter}`);
    empty.hidden = Boolean(pair);
    empty.textContent = inputMode === 'manual' ? copy.hexMissing : copy.pointMissing;
    get(`Colors${letter}`).hidden = !pair;
    for (const side of sides) {
      const rgb = side === 'Original' ? pair?.original : pair?.simulated;
      const hex = rgb ? hexOf(rgb) : '';
      get(`Hex${letter}${side}`).textContent = hex;
      get(`Swatch${letter}${side}`).style.backgroundColor = hex;
      get<HTMLButtonElement>(`Copy${letter}${side}`).disabled = !pair;
    }
  }

  function renderExport(canExport: boolean) {
    const available = !noCanvas && !noEncoder;
    format.disabled = !available || !canExport || isBusy();
    prepare.disabled = format.disabled;
    prepare.setAttribute('aria-disabled', String(format.disabled || encoding));
    prepare.setAttribute('aria-busy', String(encoding));
    if (!available) message('ExportStatus', noCanvas ? copy.canvasUnavailable : copy.pngUnavailable, true);
  }

  function render() {
    const a = currentPair('A');
    const b = currentPair('B');
    const both = a && b;
    const originalRatio = both ? describeRatio(luminanceRatio(a.original, b.original)) : null;
    const simulatedRatio = both ? describeRatio(luminanceRatio(a.simulated, b.simulated)) : null;
    const manual = inputMode === 'manual';
    const sourceLabel = manual ? copy.manualMode : copy.sourceLabel;
    const sourceSummary = manual
      ? (a && b ? `${hexOf(a.original)} / ${hexOf(b.original)}` : copy.contrastEmpty)
      : (source ? sizeText(source.pixels) : (phase === 'loading' ? copy.loading : copy.sourceEmpty));
    const resultLabel = manual || phase !== 'empty' ? copy[mode] : copy.resultLabel;
    const resultSummary = !manual && noCanvas ? copy.canvasUnavailable : simulatedRatio?.text
      ?? (manual ? (a || b ? copy.ready : copy.resultEmpty) : phase === 'empty' ? copy.resultEmpty
        : copy[phase]);

    get('Source').textContent = `${sourceLabel} · ${sourceSummary}`;
    get('Result').textContent = `${resultLabel} · ${resultSummary}`;
    get('Source').setAttribute('aria-busy', String(!manual && phase === 'loading'));
    get('Result').setAttribute('aria-busy', String(!manual && isBusy()));
    root.dataset.process = phase;
    root.dataset.input = inputMode;
    get('Image').hidden = manual;
    get('Manual').hidden = !manual;
    get('Readings').hidden = !manual && !result;
    get('ImageResults').hidden = !result;
    get('DropHint').hidden = noCanvas || Boolean(result);
    backdropFields.disabled = noCanvas;
    get('BackdropUnavailable').hidden = !noCanvas;
    get('Capability').hidden = !noCanvas;
    file.disabled = pick.disabled = sample.disabled = noCanvas;
    get<HTMLButtonElement>('Clear').disabled = phase === 'empty' && !manual
      && mode === DEFAULT_MODE && backdrop === DEFAULT_BACKDROP && !hexInputs.A.value && !hexInputs.B.value;
    message('Filename', filename);
    message('Status', issue ? copy[issue] : isBusy() ? copy[phase] : '', Boolean(issue));
    if (result && source) {
      const size = sizeText(result);
      const from = sizeText(source.original);
      get('Dimensions').textContent = size === from ? copyText('dimensions', 'size', size)
        : copyText('resized', 'size', size).replace('{original}', from);
      get('SimulatedCaption').textContent = copy[mode];
    }
    if (result) renderMarkers();
    renderPair('A', a);
    renderPair('B', b);
    get('ContrastEmpty').hidden = Boolean(both);
    get('ContrastValues').hidden = !both;
    for (const [side, ratio] of [['Original', originalRatio], ['Simulated', simulatedRatio]] as const) {
      get(`Ratio${side}`).textContent = ratio?.text ?? '';
      get(`Band${side}`).textContent = ratio ? copy[ratio.band] : '';
    }
    renderExport(manual ? Boolean(both) : Boolean(result));
    updateDegraded();
  }

  function resetPoints() {
    drafts.A = emptyDraft();
    drafts.B = emptyDraft();
    selected = 'A';
    renderCoordinates();
    message('PointError', '');
  }

  function switchInput(next: InputMode) {
    if (inputMode === next) return;
    inputMode = next;
    get<HTMLInputElement>(next === 'image' ? 'InputImage' : 'InputManual').checked = true;
    invalidateExport();
    closeCopyFallback();
    render();
  }

  function failImage(error: Issue) {
    pending = null;
    ++importRevision;
    source = null;
    filename = '';
    issue = error;
    phase = 'failed';
    clearImageResult();
    resetPoints();
    invalidateExport();
    closeCopyFallback();
    if (error === 'canvasUnavailable') {
      noCanvas = true;
      if (isCompact()) show('degraded');
      if (backdropFields.contains(active())) get('SettingsClose').focus();
      else if (active() === pick || active() === sample) get('InputManual').focus();
    }
    render();
    announce(copy[error]);
  }

  async function calculateImage() {
    const snapshot = source;
    if (!snapshot) return;
    clearImageResult();
    invalidateExport();
    closeCopyFallback();
    const revision = resultRevision;
    phase = 'processing';
    render();
    announce(copy.processing);
    await nextTask();
    if (revision !== resultRevision) return;
    try {
      const job = createSimulation(snapshot.pixels, mode, backdrop);
      if (!job) throw new Error('Invalid image pixels');
      while (!job.step(PIXELS_PER_BATCH)) {
        await nextTask();
        if (revision !== resultRevision) return;
      }
      const next = job.result;
      paint(original, next, next.original);
      paint(simulated, next, next.simulated);
      root.style.setProperty('--cb-image-width', `${next.width / next.height * 55}svh`);
      result = next;
      phase = 'ready';
      renderCoordinates();
      render();
      announce(copy.ready);
    } catch {
      failImage('canvasUnavailable');
    }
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
      const loaded = job.input === 'example' ? exampleSource() : await readLocalImage(job.input, current);
      if (!current() || loaded === null) return;
      if (typeof loaded === 'string') failImage(loaded);
      else {
        source = loaded;
        void calculateImage();
      }
    } catch {
      if (current()) failImage('damagedFile');
    } finally {
      reading = false;
      void readPending();
    }
  }

  function importImage(input: File | 'example') {
    if (noCanvas) return;
    switchInput('image');
    pending = { input, revision: ++importRevision };
    source = null;
    filename = input === 'example' ? '' : input.name;
    issue = null;
    phase = 'loading';
    clearImageResult();
    resetPoints();
    invalidateExport();
    closeCopyFallback();
    render();
    announce(copy.loading);
    void readPending();
  }

  function coordChanged(axis: Axis) {
    if (!result) return;
    const draft = drafts[selected];
    draft.raw[axis] = coords[axis].value;
    draft.touched[axis] = true;
    draft.point = null;
    message('PointError', '');
    closeCopyFallback();
    fieldError(coords[axis], `Coord${axis}Error`, coordinateError(axis, draft));
    render();
  }

  function setPoint(point: Point) {
    if (!result) return;
    drafts[selected] = { point, raw: { X: String(point.x), Y: String(point.y) }, touched: { X: false, Y: false } };
    if (selected === 'A') selected = 'B';
    message('PointError', '');
    closeCopyFallback();
    renderCoordinates();
    render();
  }

  function submitCoordinates() {
    if (!result || inputMode !== 'image') return;
    const draft = drafts[selected];
    for (const axis of axes) {
      draft.raw[axis] = coords[axis].value;
      draft.touched[axis] = true;
    }
    const x = parseCoordinate(draft.raw.X, result.width);
    const y = parseCoordinate(draft.raw.Y, result.height);
    if (x !== null && y !== null) {
      setPoint({ x, y });
      return;
    }
    draft.point = null;
    closeCopyFallback();
    renderCoordinates();
    render();
    const invalid = x === null ? 'X' : 'Y';
    coords[invalid].focus();
    announce(coordinateError(invalid, draft));
  }

  function sampleCanvas(event: MouseEvent, canvas: HTMLCanvasElement) {
    if (!result || inputMode !== 'image') return;
    const point = clientPoint(event.clientX, event.clientY, canvas.getBoundingClientRect(), result);
    if (point) setPoint(point);
    else {
      drafts[selected].point = null;
      closeCopyFallback();
      message('PointError', copy.pointOutside, true);
      render();
      announce(copy.pointOutside);
    }
  }

  function renderManualErrors() {
    for (const letter of letters) {
      const parsed = normalizeHex(hexInputs[letter].value);
      fieldError(hexInputs[letter], `Hex${letter}Error`, !parsed.ok && manualTouched[letter] ? copy[parsed.error] : '');
    }
  }

  function editManual(letter?: Letter) {
    if (letter) manualTouched[letter] = true;
    else manualTouched.A = manualTouched.B = true;
    invalidateExport();
    closeCopyFallback();
    renderManualErrors();
    render();
    if (!letter) announce(get('HexAError').textContent || get('HexBError').textContent || copy.ready);
  }

  async function copyColor(letter: Letter, side: typeof sides[number]) {
    const pair = currentPair(letter);
    if (!pair) return;
    closeCopyFallback();
    const revision = copyRevision;
    const hex = hexOf(side === 'Original' ? pair.original : pair.simulated);
    try {
      await navigator.clipboard.writeText(hex);
      if (revision === copyRevision) announce(copyText('copySuccess', 'hex', hex));
    } catch {
      if (revision !== copyRevision) return;
      get<HTMLInputElement>('CopyValue').value = hex;
      get('CopyFallback').hidden = false;
      updateDegraded();
      announce(copy.manualCopy);
    }
  }

  async function preparePng() {
    if (prepare.disabled || encoding) return;
    invalidateExport();
    const selectedFormat = format.value as ExportFormat;
    const selectedMode = mode;
    const revision = exportRevision;
    encoding = true;
    message('ExportStatus', copy.encoding);
    render();
    announce(copy.encoding);
    await nextTask();
    if (revision !== exportRevision) return;
    let encodeOperation: number | null = null;
    try {
      let snapshot = result;
      if (inputMode === 'manual') {
        const a = manualPair('A')!;
        const b = manualPair('B')!;
        const half = SWATCH_SIZE.width / 2;
        const pixels = solidBands([half, half], SWATCH_SIZE.height, [[...a.original, 255], [...b.original, 255]]);
        snapshot = simulateImage(pixels, selectedMode, backdrop);
      }
      if (!snapshot) throw new Error('Missing simulation');
      encodeOperation = ++encodeOperationSequence;
      root.dataset.encodeOperation = String(encodeOperation);
      const blob = await encodePng(snapshot, selectedFormat);
      if (revision !== exportRevision) return;
      downloadUrl = URL.createObjectURL(blob);
      download.href = downloadUrl;
      download.download = `color-blindness-${selectedMode}-${selectedFormat}.png`;
      download.hidden = false;
      message('ExportStatus', copy.pngReady);
      announce(copy.pngReady);
    } catch {
      if (revision !== exportRevision) return;
      message('ExportStatus', copy.pngFailed, true);
      announce(copy.pngFailed);
    } finally {
      if (revision === exportRevision) {
        encoding = false;
        render();
      }
      if (encodeOperation !== null) {
        // Tests wait for this actual promise continuation before checking stale results.
        root.dataset.encodeSettledOperation = String(encodeOperation);
      }
    }
  }

  function clearAll() {
    pending = null;
    ++importRevision;
    phase = 'empty';
    issue = null;
    source = null;
    filename = '';
    clearImageResult();
    resetPoints();
    for (const letter of letters) {
      hexInputs[letter].value = '';
      manualTouched[letter] = false;
    }
    renderManualErrors();
    mode = DEFAULT_MODE;
    backdrop = DEFAULT_BACKDROP;
    format.value = 'simulation';
    get<HTMLInputElement>(`Mode-${mode}`).checked = true;
    get<HTMLInputElement>(`Backdrop-${backdrop}`).checked = true;
    file.value = '';
    switchInput('image');
    invalidateExport();
    closeCopyFallback();
    render();
    (noCanvas ? get('InputManual') : pick).focus({ preventScroll: true });
    announce(copy.cleared);
  }

  const on = (id: string, event: string, callback: EventListener) => get(id).addEventListener(event, callback);

  exit.addEventListener('click', event => {
    event.preventDefault();
    toggleView();
  });
  document.addEventListener('fullscreenchange', () => {
    if (viewMode === 'fullscreen' && document.fullscreenElement !== root) leaveFullscreen();
  });
  document.addEventListener('pointermove', event => {
    if (isCompact() && revealTriggers.includes('pointer') && event.pointerType !== 'touch'
      && matchMedia('(any-pointer: fine)').matches
      && event.clientX >= 0 && event.clientX < CORNER_SIZE && event.clientY >= 0 && event.clientY < CORNER_SIZE) show('reveal');
    else if (view === 'reveal') scheduleHide();
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
    const key = `${event.ctrlKey ? 'Control+' : ''}${event.metaKey ? 'Meta+' : ''}${event.key}`;
    const action = shortcut[key];
    if (action === 'settings' && !event.repeat) {
      event.preventDefault();
      toggleSettings();
    } else if (action === 'fullscreen' && !event.repeat) {
      event.preventDefault();
      void toggleFullscreen();
    } else if (action === 'exit' && !isCompact()) {
      event.preventDefault();
      toggleView();
    } else if (action === 'simulate' && view === 'reveal' && root.contains(active())) {
      event.preventDefault();
      if (inputMode === 'manual') editManual();
      else if (get('Coordinates').contains(active())) submitCoordinates();
      else if (source) void calculateImage();
    }
  });

  on('SettingsToggle', 'click', () => toggleSettings(settingsToggle));
  on('SettingsClose', 'click', () => toggleSettings());
  on('Fullscreen', 'click', () => void toggleFullscreen(get('Fullscreen')));
  on('Pick', 'click', () => {
    switchInput('image');
    file.click();
  });
  on('Sample', 'click', () => importImage('example'));
  on('Clear', 'click', clearAll);
  file.addEventListener('change', () => {
    const files = file.files ? Array.from(file.files) : [];
    file.value = '';
    if (files.length === 1) importImage(files[0]);
    else if (files.length > 1) failImage('multipleFiles');
  });

  reveal.addEventListener('dragover', event => {
    event.preventDefault();
    if (!noCanvas) reveal.dataset.dragging = '';
  });
  reveal.addEventListener('dragleave', event => {
    if (!(event.relatedTarget instanceof Node) || !reveal.contains(event.relatedTarget)) delete reveal.dataset.dragging;
  });
  reveal.addEventListener('drop', event => {
    event.preventDefault();
    delete reveal.dataset.dragging;
    if (noCanvas) return;
    switchInput('image');
    const transfer = event.dataTransfer;
    const files = Array.from(transfer?.files ?? []);
    const remote = transfer?.getData('text/uri-list').split(/\r?\n/).some(line => /^[a-z][a-z0-9+.-]*:/i.test(line) && !/^file:/i.test(line))
      || transfer?.types.includes('text/html');
    if (remote) failImage('remoteDrop');
    else if (files.length === 1) importImage(files[0]);
    else failImage(files.length ? 'multipleFiles' : 'remoteDrop');
  });

  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      const value = input.value;
      if (input.name === 'cb-input') switchInput(value as InputMode);
      else if (input.name === 'cb-point') {
        selected = value as Letter;
        message('PointError', '');
        renderCoordinates();
      } else {
        if (input.name === 'cb-mode') mode = value as Mode;
        else backdrop = value as Backdrop;
        invalidateExport();
        closeCopyFallback();
        if (source) void calculateImage();
        else render();
      }
    });
  }
  for (const letter of letters) {
    hexInputs[letter].addEventListener('input', () => editManual(letter));
    for (const side of sides) on(`Copy${letter}${side}`, 'click', () => void copyColor(letter, side));
  }
  for (const axis of axes) coords[axis].addEventListener('input', () => coordChanged(axis));
  for (const canvas of [original, simulated]) canvas.addEventListener('click', event => sampleCanvas(event, canvas));
  on('Coordinates', 'submit', event => {
    event.preventDefault();
    submitCoordinates();
  });
  on('Manual', 'submit', event => {
    event.preventDefault();
    editManual();
  });
  on('ExportFormat', 'change', () => {
    invalidateExport();
    render();
  });
  on('Prepare', 'click', () => void preparePng());
  window.addEventListener('pagehide', event => {
    invalidateExport();
    if (event.persisted) render();
    else {
      ++importRevision;
      ++resultRevision;
      pending = null;
      source = result = null;
      releaseCanvas(original);
      releaseCanvas(simulated);
    }
  });

  render();
  show('primary');
  if (noCanvas) announce(copy.canvasUnavailable);
}

const root = document.querySelector<HTMLElement>('#colorBlindness');
if (root) init(root);
