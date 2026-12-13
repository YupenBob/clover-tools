import presentation from '../../data/tool-presentation/favicon-generator.json';
import {
  DEFAULT_OPTIONS, ICONS, LINK_MARKUP, SVG_BYTE_LIMIT, composeIcon, inspectBitmap,
  looksLikeXml, validateIconPng, validateOptions, type IconOptions, type RawOptions,
} from '../lib/favicon-generator';
import { inputSizeError, withinImageLimits, type Dimensions } from '../lib/image-convert';
import type { FaviconCopy } from '../lib/favicon-generator-i18n';
import { prepareSvg } from './favicon-generator-svg';

type Process = 'empty' | 'decoding' | 'source-ready' | 'generating' | 'ready' | 'error';
type View = 'primary' | 'reveal' | 'settingsOpen' | 'degraded' | 'fullscreen';
type CompactView = 'primary' | 'degraded';
type Input = File | 'sample';
type Decoded = { image: CanvasImageSource; width: number; height: number; release: () => void };
type Source = Decoded & { label: string; name: string; viewport?: Dimensions };
type IconResult = typeof ICONS[number] & { url: string; upscale: boolean };

class ToolError extends Error {
  constructor(readonly code: keyof FaviconCopy) { super(code); }
}

function encodePng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob?.size ? resolve(blob) : reject(new ToolError('errorEncode')), 'image/png');
  });
}

function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context || typeof canvas.toBlob !== 'function') throw new ToolError('errorCanvas');
  return context;
}

async function sampleFile(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  try {
    const context = canvasContext(canvas);
    context.fillStyle = '#16906E';
    context.fillRect(0, 8, 64, 32);
    context.fillStyle = '#FFD36C';
    context.beginPath();
    context.arc(32, 24, 12, 0, Math.PI * 2);
    context.fill();
    return new File([await encodePng(canvas)], name, { type: 'image/png' });
  } finally {
    canvas.width = canvas.height = 0;
  }
}

async function decodeImage(blob: Blob, vector: boolean, current: () => boolean): Promise<Decoded | null> {
  if (!vector && typeof createImageBitmap === 'function') {
    try {
      const image = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { image, width: image.width, height: image.height, release: () => image.close() };
    } catch {
      // HTMLImageElement can decode formats unavailable through ImageBitmap.
    }
  }
  if (!current()) return null;
  const image = new Image();
  const url = URL.createObjectURL(blob);
  const release = () => image.removeAttribute('src');
  try {
    image.src = url;
    await image.decode();
    return { image, width: image.naturalWidth, height: image.naturalHeight, release };
  } catch (error) {
    release();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function setup(root: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const t = JSON.parse(get('fgCopyData').textContent ?? '{}') as FaviconCopy;
  const exit = get<HTMLAnchorElement>('fgExit');
  const reveal = get('fgReveal');
  const settings = get<HTMLFormElement>('fgSettings');
  const sourceSlot = get('fgSource');
  const resultSlot = get('fgResult');
  const sourceName = get('fgSourceName');
  const drop = get('fgDrop');
  const file = get<HTMLInputElement>('fgFile');
  const sample = get<HTMLButtonElement>('fgSample');
  const generate = get<HTMLButtonElement>('fgGenerate');
  const clear = get<HTMLButtonElement>('fgClear');
  const download = get<HTMLButtonElement>('fgDownloadAll');
  const copy = get<HTMLButtonElement>('fgCopy');
  const markup = get<HTMLTextAreaElement>('fgMarkup');
  const grid = get('fgPreviewGrid');
  const settingsToggle = get<HTMLButtonElement>('fgSettingsToggle');
  const fullscreen = get<HTMLButtonElement>('fgFullscreen');
  const feedback = get('fgFeedback');
  const receipt = get('fgReceipt');
  const live = get('fgLive');
  const fullscreenNotice = get('fgFullscreenNotice');
  const fields = {
    background: { input: get<HTMLSelectElement>('fgBackground'), error: get('fgBackgroundError') },
    color: { input: get<HTMLInputElement>('fgColor'), error: get('fgColorError') },
    radius: { input: get<HTMLInputElement>('fgRadius'), error: get('fgRadiusError') },
    padding: { input: get<HTMLInputElement>('fgPadding'), error: get('fgPaddingError') },
  };
  const { interaction, states } = presentation;
  const probe = document.createElement('canvas');
  let canvasAvailable = true;
  try { canvasContext(probe); } catch { canvasAvailable = false; }
  probe.width = probe.height = 0;
  const compact: CompactView = canvasAvailable ? 'primary' : 'degraded';

  let view: View = compact;
  let process: Process = 'empty';
  let options = DEFAULT_OPTIONS;
  let source: Source | null = null;
  let pendingInput: Input | null = null;
  let batch: IconResult[] = [];
  let encodingCanvas: HTMLCanvasElement | null = null;
  let version = 0;
  let decodeOperationSequence = 0;
  let encodeOperationSequence = 0;
  let hideTimer: number | undefined;
  let settingsFrom: CompactView | 'reveal' = compact;
  let settingsFocus: HTMLElement | null = null;
  let fullscreenFrom: Exclude<View, 'fullscreen'> = compact;
  let fullscreenFocus: HTMLElement | null = null;
  let fullscreenAttempt = 0;

  function announce(message: string) {
    live.textContent = message;
  }

  function report(message: string, error = false) {
    feedback.hidden = !message;
    feedback.toggleAttribute('data-error', error);
    feedback.textContent = message;
    announce(message);
  }

  function reportReceipt(message: string) {
    receipt.textContent = message;
    receipt.hidden = !message;
    if (message) announce(message);
  }

  function updateTask(next: Process = process) {
    process = next;
    root.dataset.process = process;
    const decoding = process === 'decoding';
    const generating = process === 'generating';
    sourceSlot.setAttribute('aria-busy', String(decoding));
    resultSlot.setAttribute('aria-busy', String(generating));
    grid.setAttribute('aria-busy', String(generating));
    sourceSlot.textContent = `${t.sourceLabel} · ${source ? `${source.label} · ${source.width} × ${source.height} px` : t.sourceEmpty}`;
    resultSlot.textContent = `${t.resultLabel} · ${batch.length ? `${batch.length} PNG` : t.resultEmpty}`;
    sourceName.textContent = source?.name ?? '';
    sourceName.hidden = !source;
    generate.disabled = !source || !canvasAvailable || decoding || generating;
    clear.disabled = process === 'empty' && options === DEFAULT_OPTIONS;
    download.hidden = download.disabled = !batch.length;
    copy.disabled = !batch.length;
    markup.value = batch.length ? LINK_MARKUP : '';
  }

  function renderPreviews() {
    grid.replaceChildren();
    grid.hidden = view !== 'reveal' || !batch.length;
    if (grid.hidden) return;
    for (const icon of batch) {
      const card = document.createElement('li');
      const matte = document.createElement('div');
      matte.className = 'fg-matte';
      const img = document.createElement('img');
      const previewSide = icon.size <= 48 ? icon.size : 64;
      img.width = img.height = previewSide;
      img.alt = t.previewAlt.replace('{size}', String(icon.size));
      img.src = icon.url;
      matte.append(img);
      const size = document.createElement('strong');
      size.textContent = `${icon.size} × ${icon.size} px`;
      const name = document.createElement('span');
      name.className = 'fg-file';
      name.textContent = icon.name;
      card.append(matte, size, name);
      if (icon.upscale) {
        const warning = document.createElement('p');
        warning.className = 'fg-upscale';
        warning.textContent = t.upscaleWarning;
        card.append(warning);
      }
      const link = document.createElement('a');
      link.className = 'btn';
      link.href = icon.url;
      link.download = icon.name;
      link.textContent = t.downloadOne;
      link.setAttribute('aria-label', `${t.downloadOne} · ${icon.name}`);
      link.dataset.astroPrefetch = 'false';
      card.append(link);
      grid.append(card);
    }
  }

  function restoreFocus(target?: HTMLElement | null) {
    if (target instanceof HTMLAnchorElement && target.download && !target.isConnected) {
      const name = target.download;
      target = Array.from(grid.querySelectorAll<HTMLAnchorElement>('a[download]'))
        .find(link => link.download === name);
    }
    if (target?.isConnected && target.getClientRects().length && !target.matches(':disabled')) {
      target.focus();
    } else {
      exit.focus({ preventScroll: true });
    }
  }

  function resetHideTimer() {
    window.clearTimeout(hideTimer);
    if (view === 'reveal' && interaction.autoHideMs > 0) {
      hideTimer = window.setTimeout(() => changeView(compact, exit), interaction.autoHideMs);
    }
  }

  function changeView(next: View, focus?: HTMLElement | null) {
    view = next;
    root.dataset.presentationState = next;
    settings.hidden = next !== 'settingsOpen';
    reveal.hidden = next !== 'reveal';
    exit.setAttribute('aria-expanded', String(states[next].allowInteractives));
    exit.setAttribute('aria-controls', next === 'settingsOpen' ? settings.id : reveal.id);
    exit.setAttribute('aria-label', next === 'fullscreen' ? t.exitFullscreen
      : next === 'settingsOpen' ? t.cancelSettings : next === 'reveal' ? t.hideControls : t.showControls);
    renderPreviews();
    resetHideTimer();
    if (focus !== undefined) restoreFocus(focus);
  }

  function invalidateBatch() {
    version++;
    if (encodingCanvas) {
      encodingCanvas.width = encodingCanvas.height = 0;
      encodingCanvas = null;
    }
    const previous = batch;
    batch = [];
    renderPreviews();
    reportReceipt('');
    for (const icon of previous) URL.revokeObjectURL(icon.url);
  }

  function releaseSource() {
    source?.release();
    source = null;
  }

  function clearFieldError(key: keyof RawOptions) {
    const field = fields[key];
    field.input.removeAttribute('aria-invalid');
    field.error.hidden = true;
  }

  function resetDraft() {
    fields.background.input.value = options.background;
    fields.color.input.value = options.color;
    fields.color.input.disabled = options.background !== 'solid';
    fields.radius.input.value = String(options.radius);
    fields.padding.input.value = String(options.padding);
    for (const key of Object.keys(fields) as (keyof RawOptions)[]) clearFieldError(key);
  }

  function openSettings(trigger?: HTMLElement) {
    if (view === 'fullscreen' || view === 'settingsOpen') return;
    settingsFrom = view;
    settingsFocus = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    resetDraft();
    changeView('settingsOpen', fields.background.input);
  }

  function closeSettings() {
    resetDraft();
    changeView(settingsFrom, settingsFocus);
  }

  async function openInput(input: Input) {
    const operation = ++decodeOperationSequence;
    root.dataset.decodeOperation = String(operation);
    invalidateBatch();
    releaseSource();
    const job = version;
    const current = () => job === version;
    pendingInput = input;
    updateTask('decoding');
    report(t.decoding);

    try {
      const chosen = input === 'sample' ? await sampleFile(t.sampleFilename) : input;
      if (!current()) return;
      const limit = inputSizeError(chosen.size);
      if (limit) throw new ToolError(limit);
      // Only read a bounded prefix before deciding whether the SVG limit applies.
      const probeSize = Math.min(chosen.size, SVG_BYTE_LIMIT);
      const prefix = new Uint8Array(await chosen.slice(0, probeSize).arrayBuffer());
      if (job !== version) return;
      const vector = looksLikeXml(prefix);
      let label: string;
      let blob: Blob;
      let viewport: Dimensions | undefined;
      if (vector) {
        if (chosen.size > SVG_BYTE_LIMIT) throw new ToolError('svgLimit');
        const prepared = prepareSvg(prefix);
        if (!prepared.ok) throw new ToolError(prepared.code);
        const { svg, width, height } = prepared.value;
        viewport = { width, height };
        label = 'SVG';
        blob = new Blob([svg], { type: 'image/svg+xml' });
      } else {
        const bytes = chosen.size === probeSize ? prefix : new Uint8Array(await chosen.arrayBuffer());
        if (job !== version) return;
        const checked = inspectBitmap(bytes);
        if (!checked.ok) throw new ToolError(checked.code);
        label = checked.value.label;
        blob = chosen.slice(0, chosen.size, checked.value.mime);
      }

      let decoded: Decoded | null;
      try {
        decoded = await decodeImage(blob, vector, current);
      } catch {
        throw new ToolError(vector ? 'errorSvg' : 'errorInput');
      }
      if (!decoded) return;
      if (job !== version || !withinImageLimits(decoded)) {
        decoded.release();
        if (job === version) throw new ToolError('decodedLimit');
        return;
      }

      source = { ...decoded, viewport, label, name: chosen.name };
      updateTask('source-ready');
      report(t.sourceReady);
    } catch (error) {
      if (job !== version) return;
      updateTask('error');
      report(t[error instanceof ToolError ? error.code : 'errorInput'], true);
    } finally {
      if (job === version) pendingInput = null;
      // Expose completion of the actual decode continuation, including stale jobs.
      root.dataset.decodeSettledOperation = String(operation);
    }
  }

  function receiveFiles(files: FileList | readonly File[]) {
    if (!files.length) return;
    if (files.length === 1) {
      void openInput(files[0]);
      return;
    }
    invalidateBatch();
    releaseSource();
    pendingInput = null;
    updateTask('error');
    report(t.manyFiles, true);
  }

  async function generateBatch() {
    if (view !== 'reveal' || generate.disabled || !source) return;
    const operation = ++encodeOperationSequence;
    root.dataset.encodeOperation = String(operation);
    const input = source;
    const usedOptions: IconOptions = options;
    invalidateBatch();
    const job = version;
    const canvas = document.createElement('canvas');
    encodingCanvas = canvas;
    const results: (typeof ICONS[number] & { png: Blob; upscale: boolean })[] = [];
    const urls: IconResult[] = [];
    const progress = (count: number) => t.generating.replace('{count}', String(count)).replace('{total}', String(ICONS.length));
    updateTask('generating');
    report(progress(0));
    try {
      const context = canvasContext(canvas);
      for (const icon of ICONS) {
        const { size } = icon;
        const fit = composeIcon(input.viewport ?? input, size, usedOptions, Boolean(input.viewport));
        // Resizing resets the clipping region and clears all pixels.
        canvas.width = canvas.height = size;
        context.beginPath();
        if (fit.radius > 0) {
          context.moveTo(fit.radius, 0);
          context.arcTo(size, 0, size, size, fit.radius);
          context.arcTo(size, size, 0, size, fit.radius);
          context.arcTo(0, size, 0, 0, fit.radius);
          context.arcTo(0, 0, size, 0, fit.radius);
          context.closePath();
        } else {
          context.rect(0, 0, size, size);
        }
        context.clip();
        if (usedOptions.background === 'solid') {
          context.fillStyle = usedOptions.color;
          context.fillRect(0, 0, size, size);
        }
        context.imageSmoothingQuality = 'high';
        context.drawImage(input.image, fit.x, fit.y, fit.width, fit.height);
        const png = await encodePng(canvas);
        if (job !== version) return;
        const bytes = new Uint8Array(await png.arrayBuffer());
        if (job !== version) return;
        if (!validateIconPng(png.type, bytes, size).ok) throw new ToolError('errorEncode');
        results.push({ ...icon, png, upscale: fit.upscale });
        report(progress(results.length));
      }

      for (const { png, ...icon } of results) urls.push({ ...icon, url: URL.createObjectURL(png) });
      batch = urls;
      updateTask('ready');
      renderPreviews();
      report(t.ready);
    } catch (error) {
      for (const icon of urls) URL.revokeObjectURL(icon.url);
      if (job !== version) return;
      batch = [];
      renderPreviews();
      updateTask('error');
      report(t[error instanceof ToolError ? error.code : 'errorEncode'], true);
    } finally {
      if (encodingCanvas === canvas) {
        canvas.width = canvas.height = 0;
        encodingCanvas = null;
      }
      // Expose completion after the encoding promise and its cleanup have settled.
      root.dataset.encodeSettledOperation = String(operation);
    }
  }

  function resetTask(announceClear: boolean) {
    invalidateBatch();
    releaseSource();
    pendingInput = null;
    file.value = '';
    options = DEFAULT_OPTIONS;
    resetDraft();
    updateTask('empty');
    report(announceClear ? t.cleared : '');
  }

  function restoreFullscreenView() {
    fullscreenAttempt++;
    root.dataset.presentationMode = 'inline';
    if (canvasAvailable) delete root.dataset.presentationDegraded;
    else root.dataset.presentationDegraded = 'canvas';
    changeView(fullscreenFrom, fullscreenFocus);
  }

  async function enterFullscreen(trigger?: HTMLElement) {
    if (view === 'fullscreen') return;
    fullscreenFrom = view;
    fullscreenFocus = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const attempt = ++fullscreenAttempt;
    root.dataset.presentationMode = 'fallback';
    changeView('fullscreen', exit);
    try {
      if (!root.requestFullscreen) throw new Error('Fullscreen API unavailable');
      await root.requestFullscreen();
      if (attempt !== fullscreenAttempt) {
        if (root.dataset.presentationState !== 'fullscreen' && document.fullscreenElement === root) await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement !== root) throw new Error('Fullscreen unavailable');
      root.dataset.presentationMode = 'fullscreen';
      fullscreenNotice.hidden = true;
    } catch {
      if (attempt !== fullscreenAttempt) return;
      root.dataset.presentationDegraded = 'fullscreen';
      fullscreenNotice.hidden = false;
      announce(t.fullscreenFallback);
    }
  }

  async function leaveFullscreen() {
    if (document.fullscreenElement !== root) {
      restoreFullscreenView();
      return;
    }
    try {
      await document.exitFullscreen();
      if (root.dataset.presentationState === 'fullscreen') restoreFullscreenView();
    } catch {
      if (document.fullscreenElement !== root) restoreFullscreenView();
      else announce(t.exitFullscreen);
    }
  }

  function exitView() {
    if (view === 'fullscreen') void leaveFullscreen();
    else if (view === 'settingsOpen') closeSettings();
    else if (view === 'reveal') changeView(compact, exit);
    else changeView('reveal', exit);
  }

  exit.addEventListener('click', event => {
    event.preventDefault();
    exitView();
  });
  get('fgPick').addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    if (file.files) receiveFiles(file.files);
    file.value = '';
  });
  sample.addEventListener('click', () => void openInput('sample'));
  generate.addEventListener('click', () => void generateBatch());
  clear.addEventListener('click', () => {
    resetTask(true);
    restoreFocus(get('fgPick'));
  });
  settingsToggle.addEventListener('click', () => openSettings(settingsToggle));
  get('fgCancel').addEventListener('click', closeSettings);
  fullscreen.addEventListener('click', () => void enterFullscreen(fullscreen));
  document.addEventListener('fullscreenchange', () => {
    if (view === 'fullscreen' && document.fullscreenElement !== root && root.dataset.presentationMode === 'fullscreen') {
      restoreFullscreenView();
    }
  });

  for (const type of ['dragenter', 'dragover']) {
    drop.addEventListener(type, event => {
      const drag = event as DragEvent;
      if (!drag.dataTransfer?.types.includes('Files')) return;
      drag.preventDefault();
      drag.dataTransfer.dropEffect = 'copy';
      drop.setAttribute('data-drag', '');
    });
  }
  drop.addEventListener('dragleave', event => {
    if (!drop.contains(event.relatedTarget as Node | null)) drop.removeAttribute('data-drag');
  });
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.removeAttribute('data-drag');
    if (event.dataTransfer) receiveFiles(event.dataTransfer.files);
  });

  download.addEventListener('click', () => {
    if (!batch.length || view !== 'reveal') return;
    for (const link of grid.querySelectorAll<HTMLAnchorElement>('a[download]')) link.click();
    reportReceipt(t.downloadRequested);
  });

  copy.addEventListener('click', async () => {
    if (!batch.length || view !== 'reveal') return;
    const job = version;
    try {
      await navigator.clipboard.writeText(markup.value);
      if (job === version) reportReceipt(t.copied);
    } catch {
      if (job !== version || view !== 'reveal') return;
      markup.focus();
      markup.select();
      reportReceipt(t.manualCopy);
    }
  });

  for (const key of Object.keys(fields) as (keyof RawOptions)[]) {
    fields[key].input.addEventListener('input', () => clearFieldError(key));
  }
  fields.background.input.addEventListener('change', () => {
    fields.color.input.disabled = fields.background.input.value !== 'solid';
    if (fields.color.input.disabled) clearFieldError('color');
  });
  settings.addEventListener('submit', event => {
    event.preventDefault();
    const draft = validateOptions({
      background: fields.background.input.value,
      color: fields.color.input.value,
      radius: fields.radius.input.value,
      padding: fields.padding.input.value,
    });
    if (!draft.ok) {
      for (const key of draft.fields) {
        const field = fields[key];
        field.input.setAttribute('aria-invalid', 'true');
        field.error.hidden = false;
      }
      const first = fields[draft.fields[0]];
      first.input.focus();
      announce(first.error.textContent ?? '');
      return;
    }
    if (JSON.stringify(draft.value) !== JSON.stringify(options)) {
      options = JSON.stringify(draft.value) === JSON.stringify(DEFAULT_OPTIONS) ? DEFAULT_OPTIONS : draft.value;
      if (pendingInput) {
        void openInput(pendingInput);
      } else {
        invalidateBatch();
        updateTask(source ? 'source-ready' : process === 'error' ? 'error' : 'empty');
        if (process !== 'error') report(t.settingsApplied);
      }
    }
    closeSettings();
  });

  if (interaction.revealTriggers.includes('pointer')) {
    document.addEventListener('pointermove', event => {
      if (!event.isTrusted || event.pointerType !== 'mouse' || exit.contains(event.target as Node)) return;
      if (view === 'primary' || view === 'degraded') changeView('reveal');
      else if (view === 'reveal') resetHideTimer();
    }, { passive: true });
  }
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.repeat || event.shiftKey || event.altKey) return;
    const modifier = (event.ctrlKey ? 'Control+' : '') + (event.metaKey ? 'Meta+' : '');
    const key = modifier + event.key;
    const action = interaction.shortcuts[key as keyof typeof interaction.shortcuts];
    if (action === 'generate' && view === 'reveal' && !generate.disabled) {
      event.preventDefault();
      void generateBatch();
    } else if (action === 'settings' && view !== 'fullscreen') {
      event.preventDefault();
      if (view === 'settingsOpen') closeSettings();
      else openSettings();
    } else if (action === 'fullscreen') {
      event.preventDefault();
      if (view === 'fullscreen') void leaveFullscreen();
      else void enterFullscreen();
    } else if (action === 'exit' && view !== 'primary' && view !== 'degraded') {
      event.preventDefault();
      exitView();
    }
  });

  window.addEventListener('pagehide', () => {
    resetTask(false);
    if (view === 'fullscreen') restoreFullscreenView();
  });

  root.setAttribute('data-enhanced', '');
  sample.disabled = !canvasAvailable;
  get('fgCapability').hidden = canvasAvailable;
  if (!canvasAvailable) {
    root.dataset.presentationDegraded = 'canvas';
    announce(t.errorCanvas);
  }
  resetDraft();
  updateTask();
  if (interaction.settingsInitiallyOpen) openSettings();
  else changeView(compact);
}

const root = document.querySelector<HTMLElement>(presentation.primary.root);
if (root) setup(root);
