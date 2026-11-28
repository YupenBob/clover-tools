import presentation from '../../data/tool-presentation/wcag-contrast.json';
import type { ContrastCopy } from '../lib/wcag-contrast-i18n';
import {
  criteria, cssVariables, evaluateContrast, formatRatio, opaqueCss, parseColor, replaceColorChannels,
  simulateColor, srgbHex, suggestForeground,
  type Color, type ColorError, type Contrast, type Simulation, type Suggestion,
} from '../lib/wcag-contrast';

type View = 'primary' | 'reveal' | 'settingsOpen' | 'fullscreen';
type FieldName = 'Foreground' | 'Background' | 'Base';
type CopyKind = 'foreground' | 'background' | 'css';
type Ready = { foreground: Color; background: Color; base?: Color; result: Contrast };
type FieldError = ColorError | 'baseOpaque';

const initial = presentation.appearance;
const { autoHideMs, revealTriggers, settingsInitiallyOpen } = presentation.interaction;
const shortcuts: Record<string, string> = presentation.interaction.shortcuts;
const enabled = (trigger: 'pointer' | 'focus' | 'keyboard') => revealTriggers.includes(trigger);
const halfBlack = 'rgb(0 0 0 / 50%)';

function boot(root: HTMLElement, t: ContrastCopy, signal: AbortSignal) {
  function element<T extends HTMLElement = HTMLElement>(selector: string): T {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`Missing contrast control ${selector}`);
    return node;
  }

  const primary = element('#wcagPrimary');
  const ratio = element('#wcagRatio');
  const exit = element<HTMLAnchorElement>('#wcagExit');
  const expandIcon = element('[data-wcag-expand]');
  const collapseIcon = element('[data-wcag-collapse]');
  const live = element('#wcagLive');
  const reveal = element('#wcagReveal');
  const settings = element('#wcagSettings');
  const settingsToggle = element<HTMLButtonElement>('#wcagSettingsToggle');
  const checkButton = element<HTMLButtonElement>('#wcagCheck');
  const baseEntry = element<HTMLButtonElement>('#wcagFixBase');
  const size = element<HTMLSelectElement>('#wcagSize');
  const simulation = element<HTMLSelectElement>('#wcagSimulation');
  const issue = element('#wcagIssue');
  const issueText = element('#wcagIssueText');
  const original = element('#wcagOriginal');
  const simulated = element('#wcagSimulated');
  const simulatedCard = element('#wcagSimulatedCard');
  const simulationCaption = element('#wcagSimulationCaption');
  const previews = element('.wcag-previews');
  const effectiveForeground = element('#wcagEffectiveForeground');
  const effectiveBackground = element('#wcagEffectiveBackground');
  const foregroundLuminance = element('#wcagLuminanceForeground');
  const backgroundLuminance = element('#wcagLuminanceBackground');
  const suggestionPanel = element('#wcagSuggestions');
  const suggestionStatus = element('#wcagSuggestionStatus');
  const targetLabel = element('#wcagTarget');
  const copyStatus = element('#wcagCopyStatus');
  const manualArea = element('#wcagManualArea');
  const manual = element<HTMLTextAreaElement>('#wcagManual');
  const copyButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-copy]')];
  const fields = Object.fromEntries((['Foreground', 'Background', 'Base'] as const).map((name) => [
    name,
    {
      input: element<HTMLInputElement>(`#wcag${name}`),
      error: element(`#wcag${name}Error`),
      picker: name === 'Base' ? undefined : element<HTMLInputElement>(`#wcag${name}Picker`),
      touched: false,
    },
  ])) as Record<FieldName, { input: HTMLInputElement; error: HTMLElement; picker?: HTMLInputElement; touched: boolean }>;
  const checks = (Object.keys(criteria) as (keyof typeof criteria)[]).map((criterion) => ({
    criterion,
    card: element(`[data-criterion="${criterion}"]`),
    status: element(`[data-criterion="${criterion}"] strong`),
  }));
  const candidateCards = (['dark', 'light'] as const).map((direction) => {
    const selector = `[data-candidate="${direction}"]`;
    return {
      direction,
      card: element(selector),
      swatch: element(`${selector} .wcag-swatch`),
      css: element(`${selector} code`),
      ratio: element(`${selector} [data-candidate-ratio]`),
      apply: element<HTMLButtonElement>(`${selector} button`),
      candidate: undefined as Suggestion | undefined,
    };
  });

  let view: View = 'primary';
  let settingsReturn: 'primary' | 'reveal' = 'primary';
  let settingsTrigger: HTMLElement | null = null;
  let focusReveal = false;
  let restoringFocus = false;
  let pointerActivatingExit = false;
  let pointerInCorner = false;
  let nativeFullscreenPending = false;
  let version = 0;
  let copySequence = 0;
  let frame = 0;
  let announcement = 0;
  let hideTimer = 0;
  let ready: Ready | undefined;
  let validationMessage = t.empty;

  function announce(message: string, delay = 0) {
    window.clearTimeout(announcement);
    if (delay > 0) {
      announcement = window.setTimeout(() => { live.textContent = message; }, delay);
    } else {
      live.textContent = message;
    }
  }

  function focus(node: HTMLElement, preventScroll = true) {
    restoringFocus = true;
    try {
      node.focus({ preventScroll });
    } finally {
      restoringFocus = false;
    }
  }

  function resetCopy() {
    copySequence += 1;
    if (root.dataset.presentationDegraded === 'clipboard') delete root.dataset.presentationDegraded;
    copyStatus.hidden = true;
    copyStatus.textContent = '';
    manualArea.hidden = true;
    manual.value = '';
    if (live.textContent === t.copied || live.textContent === t.manualCopy) live.textContent = '';
  }

  function showFieldError(name: FieldName, error?: FieldError, force = false) {
    const field = fields[name];
    const invalid = Boolean(error && (error !== 'empty' || force || field.touched));
    field.input.setAttribute('aria-invalid', String(invalid));
    field.input.dataset.error = error ?? '';
    const message = error === 'empty' ? t.fieldEmpty : error ? t[error] : '';
    field.error.textContent = invalid && (force || field.touched) ? message : '';
    field.error.hidden = !field.error.textContent;
  }

  function paintPreview(node: HTMLElement, foreground?: string, background?: string) {
    node.style.color = foreground ?? '';
    node.style.backgroundColor = background ?? '';
    node.textContent = foreground && background ? t.previewText : '—';
  }

  function updateSimulation() {
    const selected = simulation.value;
    simulatedCard.hidden = selected === 'original';
    simulationCaption.textContent = simulation.selectedOptions[0]?.textContent ?? '';
    const result = ready?.result;
    if (result && (selected === 'protan' || selected === 'deutan' || selected === 'tritan')) {
      const mode: Simulation = selected;
      paintPreview(simulated, simulateColor(result.foreground, mode), simulateColor(result.background, mode));
    } else {
      paintPreview(simulated);
    }
  }

  function renderResult() {
    const result = ready?.result;
    const displayed = result ? formatRatio(result.ratio) : '—';
    ratio.textContent = displayed;
    ratio.setAttribute('aria-label', `${t.ratio} ${displayed}`);
    for (const { criterion, card, status } of checks) {
      const state = result ? (result.checks[criterion] ? 'pass' : 'fail') : 'uncomputed';
      card.dataset.status = state;
      status.textContent = t[state];
    }
    const fg = result && opaqueCss(result.foreground);
    const bg = result && opaqueCss(result.background);
    effectiveForeground.textContent = fg ?? '—';
    effectiveBackground.textContent = bg ?? '—';
    foregroundLuminance.textContent = result?.foregroundLuminance.toFixed(6) ?? '—';
    backgroundLuminance.textContent = result?.backgroundLuminance.toFixed(6) ?? '—';
    previews.dataset.size = size.value;
    paintPreview(original, fg, bg);
    updateSimulation();
    for (const button of copyButtons) button.disabled = !result;
  }

  function scheduleSuggestions() {
    window.cancelAnimationFrame(frame);
    const target = size.value === 'normal' ? criteria.normalAA : criteria.largeAA;
    targetLabel.textContent = `${t.target} ≥ ${target}:1`;
    for (const card of candidateCards) {
      card.candidate = undefined;
      card.apply.disabled = true;
      card.card.hidden = true;
      card.css.textContent = '';
      card.ratio.textContent = '';
      card.swatch.style.backgroundColor = '';
    }
    const snapshot = ready;
    const active = view === 'reveal' && Boolean(snapshot);
    suggestionPanel.setAttribute('aria-busy', String(active));
    suggestionStatus.textContent = active ? t.loading : view === 'reveal' ? validationMessage : '';
    suggestionStatus.hidden = !suggestionStatus.textContent;
    if (!snapshot || !active) return;

    const requested = version;
    frame = window.requestAnimationFrame(() => {
      if (requested !== version || view !== 'reveal') return;
      const { foreground, background, base } = snapshot;
      const suggestions = suggestForeground(foreground, background, base, target);
      for (const card of candidateCards) {
        const candidate = suggestions.candidates.find(({ direction }) => direction === card.direction);
        if (!candidate) continue;
        card.candidate = candidate;
        card.css.textContent = candidate.css;
        card.ratio.textContent = formatRatio(candidate.ratio);
        card.swatch.style.backgroundColor = opaqueCss(candidate.rgb);
        card.apply.disabled = false;
        card.card.hidden = false;
      }
      suggestionStatus.textContent = suggestions.status === 'available' ? '' : t[suggestions.status];
      suggestionStatus.hidden = !suggestionStatus.textContent;
      suggestionPanel.setAttribute('aria-busy', 'false');
    });
  }

  function update(announceChange = true, force = false) {
    version += 1;
    resetCopy();
    const foreground = parseColor(fields.Foreground.input.value);
    const background = parseColor(fields.Background.input.value);
    const parsedBase = parseColor(fields.Base.input.value);
    const base = parsedBase.ok && parsedBase.value.alpha === 1 ? parsedBase.value : undefined;
    const baseMissing = background.ok && background.value.alpha < 1 && !base;
    const evaluation = foreground.ok && background.ok ? evaluateContrast(foreground.value, background.value, base) : undefined;
    ready = foreground.ok && background.ok && evaluation?.ok
      ? { foreground: foreground.value, background: background.value, base, result: evaluation.value }
      : undefined;

    showFieldError('Foreground', foreground.ok ? undefined : foreground.error, force);
    showFieldError('Background', background.ok ? undefined : background.error, force);
    const baseError = parsedBase.ok ? (base ? undefined : 'baseOpaque') : parsedBase.error;
    showFieldError('Base', baseError, baseMissing || force);
    for (const [field, parsed] of [[fields.Foreground, foreground], [fields.Background, background]] as const) {
      if (field.picker && parsed.ok) field.picker.value = srgbHex(parsed.value.rgb);
    }

    const empty = [foreground, background].some((color) => !color.ok && color.error === 'empty');
    root.dataset.process = ready ? 'ready' : empty ? 'empty' : 'invalid';
    validationMessage = baseMissing ? t.baseRequired : empty ? t.empty : t.invalid;
    issueText.textContent = ready ? '' : validationMessage;
    issue.hidden = Boolean(ready);
    baseEntry.hidden = !baseMissing;
    renderResult();
    scheduleSuggestions();

    if (announceChange) {
      const fieldMessages = [fields.Foreground, fields.Background, fields.Base].flatMap(({ input, error }) => {
        if (error.hidden || !error.textContent) return [];
        return [`${input.labels?.[0]?.textContent ?? input.getAttribute('aria-label') ?? ''} · ${error.textContent}`];
      });
      const message = ready ? `${t.ratio} ${ratio.textContent}` : [validationMessage, ...fieldMessages].join(' ');
      announce(message, force ? 0 : 210);
    } else {
      window.clearTimeout(announcement);
    }
  }

  function showPanel(panel: HTMLElement, visible: boolean) {
    panel.hidden = !visible;
    panel.inert = !visible;
  }

  function restartAutoHide() {
    window.clearTimeout(hideTimer);
    if (autoHideMs > 0 && view === 'reveal') {
      hideTimer = window.setTimeout(() => setView('primary'), autoHideMs);
    }
  }

  function setView(next: View, destination?: HTMLElement) {
    const open = next === 'reveal';
    const configuring = next === 'settingsOpen';
    const wasExpanded = view === 'reveal' || view === 'settingsOpen';
    const active = document.activeElement;
    if (open) showPanel(reveal, true);
    if (configuring) showPanel(settings, true);
    view = next;
    root.dataset.presentationState = next;
    if (next !== 'fullscreen') root.dataset.presentationMode = 'inline';
    if (destination) {
      const target = destination.getClientRects().length ? destination : open ? settingsToggle : exit;
      focus(target, !configuring);
    } else if (wasExpanded && !open && !configuring && active !== fields.Foreground.input && active !== fields.Background.input) {
      focus(exit);
    }
    if (!open) showPanel(reveal, false);
    if (!configuring) showPanel(settings, false);

    exit.setAttribute('aria-label', next === 'fullscreen' ? t.exitFullscreen : open || configuring ? t.hideControls : t.showControls);
    exit.setAttribute('aria-controls', configuring ? settings.id : reveal.id);
    exit.setAttribute('aria-expanded', String(open || configuring));
    settingsToggle.setAttribute('aria-expanded', String(configuring));
    expandIcon.hidden = open || configuring || next === 'fullscreen';
    collapseIcon.hidden = !expandIcon.hidden;
    if (!open) {
      focusReveal = false;
      resetCopy();
    }
    scheduleSuggestions();
    restartAutoHide();
  }

  function toggleSettings(trigger?: HTMLElement) {
    if (view === 'fullscreen') return;
    if (view === 'settingsOpen') {
      setView(settingsReturn, settingsTrigger ?? exit);
      settingsTrigger = null;
      return;
    }
    settingsReturn = view;
    settingsTrigger = trigger ?? (document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement : exit);
    setView('settingsOpen', fields.Base.input);
  }

  function leaveFullscreen(next: 'primary' | 'reveal' = 'primary') {
    delete root.dataset.presentationDegraded;
    setView(next);
    if (document.fullscreenElement === root) {
      void document.exitFullscreen().catch(() => {
        if (document.fullscreenElement !== root) return;
        setView('fullscreen');
        root.dataset.presentationMode = 'fullscreen';
      });
    }
  }

  function fullscreenFallback() {
    root.dataset.presentationDegraded = 'fullscreen';
    announce(t.fullscreenFallback);
  }

  async function toggleFullscreen() {
    if (view === 'fullscreen') {
      leaveFullscreen();
      return;
    }
    setView('fullscreen');
    root.dataset.presentationMode = 'fallback';
    if (!root.requestFullscreen || nativeFullscreenPending) {
      fullscreenFallback();
      return;
    }
    nativeFullscreenPending = true;
    try {
      await root.requestFullscreen();
      if (root.dataset.presentationState === 'fullscreen') {
        delete root.dataset.presentationDegraded;
        root.dataset.presentationMode = 'fullscreen';
      } else if (document.fullscreenElement === root) {
        await document.exitFullscreen();
      }
    } catch {
      if (root.dataset.presentationState === 'fullscreen') fullscreenFallback();
    } finally {
      nativeFullscreenPending = false;
    }
  }

  function closeView() {
    if (view === 'fullscreen') leaveFullscreen();
    else if (view === 'settingsOpen') toggleSettings();
    else if (view === 'reveal') setView('primary');
  }

  function check() {
    if (view === 'fullscreen') leaveFullscreen('reveal');
    else if (view !== 'reveal') setView('reveal', view === 'settingsOpen' ? checkButton : undefined);
    for (const field of Object.values(fields)) field.touched = true;
    update(true, true);
  }

  function load(foreground: string, background: string, base?: string) {
    fields.Foreground.input.value = foreground;
    fields.Background.input.value = background;
    if (base !== undefined) fields.Base.input.value = base;
    for (const field of Object.values(fields)) field.touched = false;
    update();
  }

  async function copy(kind: CopyKind, button: HTMLButtonElement) {
    if (!ready) return;
    resetCopy();
    const requested = version;
    const sequence = copySequence;
    const text = kind === 'css' ? cssVariables(ready.foreground, ready.background, ready.base) : ready[kind].original;
    const current = () => requested === version && sequence === copySequence && view === 'reveal';
    try {
      await navigator.clipboard.writeText(text);
      if (!current()) return;
      copyStatus.textContent = t.copied;
      copyStatus.hidden = false;
      announce(t.copied);
    } catch {
      if (!current()) return;
      root.dataset.presentationDegraded = 'clipboard';
      manual.value = text;
      manualArea.hidden = false;
      if (document.activeElement === button) {
        focus(manual, false);
        manual.select();
      }
      announce(t.manualCopy);
    }
  }

  for (const [name, field] of Object.entries(fields) as [FieldName, typeof fields.Foreground][]) {
    field.input.addEventListener('input', () => update(), { signal });
    field.input.addEventListener('blur', () => {
      if (field.touched) return;
      field.touched = true;
      const error = field.input.dataset.error as FieldError | '';
      if (!error) return;
      showFieldError(name, error);
      announce(`${field.input.labels?.[0]?.textContent ?? field.input.getAttribute('aria-label')} · ${field.error.textContent}`, 210);
    }, { signal });
    const picker = field.picker;
    if (picker) {
      picker.addEventListener('change', () => {
        // Commit only the confirmed native selection so cancel leaves the text intact.
        const next = replaceColorChannels(picker.value, parseColor(field.input.value));
        if (field.input.value !== next) {
          field.input.value = next;
          update();
        }
      }, { signal });
    }
  }
  size.addEventListener('change', () => update(false), { signal });
  simulation.addEventListener('change', updateSimulation, { signal });
  checkButton.addEventListener('click', check, { signal });
  settingsToggle.addEventListener('click', () => toggleSettings(settingsToggle), { signal });
  baseEntry.addEventListener('click', () => toggleSettings(baseEntry), { signal });
  element('#wcagSettingsClose').addEventListener('click', () => toggleSettings(), { signal });
  element('#wcagFullscreen').addEventListener('click', () => { void toggleFullscreen(); }, { signal });
  element('#wcagSampleBasic').addEventListener('click', () => load('#000000', initial.background), { signal });
  element('#wcagSampleAlpha').addEventListener('click', () => load(halfBlack, halfBlack, initial.background), { signal });
  element('#wcagClear').addEventListener('click', () => {
    size.selectedIndex = 0;
    simulation.selectedIndex = 0;
    load('', '', initial.background);
  }, { signal });
  for (const card of candidateCards) {
    card.apply.addEventListener('click', () => {
      if (!card.candidate || !ready) return;
      fields.Foreground.input.value = card.candidate.css;
      focus(fields.Foreground.input, false);
      update(true, true);
    }, { signal });
  }
  for (const button of copyButtons) {
    button.addEventListener('click', () => { void copy(button.dataset.copy as CopyKind, button); }, { signal });
  }

  exit.addEventListener('pointerdown', () => { pointerActivatingExit = true; }, { signal });
  document.addEventListener('pointerup', () => { pointerActivatingExit = false; }, { signal });
  document.addEventListener('pointercancel', () => { pointerActivatingExit = false; }, { signal });
  exit.addEventListener('focus', () => {
    if (!pointerActivatingExit && !restoringFocus && view === 'primary' && enabled('focus') && exit.matches(':focus-visible')) {
      setView('reveal');
      focusReveal = true;
    }
  }, { signal });
  exit.addEventListener('blur', () => {
    focusReveal = false;
    pointerActivatingExit = false;
  }, { signal });
  exit.addEventListener('click', (event) => {
    event.preventDefault();
    pointerActivatingExit = false;
    if (view === 'primary') setView('reveal');
    else if (focusReveal) focusReveal = false;
    else closeView();
  }, { signal });
  document.addEventListener('pointermove', (event) => {
    const inCorner = event.pointerType === 'mouse' && event.clientX < 48 && event.clientY < 48;
    if (inCorner && !pointerInCorner && view === 'primary' && enabled('pointer')) setView('reveal');
    pointerInCorner = inCorner;
    if (autoHideMs > 0) restartAutoHide();
  }, { signal, passive: true });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && view === 'fullscreen' && root.dataset.presentationMode === 'fullscreen') {
      leaveFullscreen();
    }
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229 || event.repeat || !enabled('keyboard')) return;
    const chord = `${event.ctrlKey ? 'Control+' : ''}${event.metaKey ? 'Meta+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${event.key}`;
    const action = shortcuts[chord];
    if (!action || action === 'exit' && view === 'primary') return;
    event.preventDefault();
    if (action === 'check') check();
    if (action === 'settings') toggleSettings();
    if (action === 'fullscreen') void toggleFullscreen();
    if (action === 'exit') closeView();
  }, { signal });

  update(false);
  const staticHelpWasOpen = window.location.hash === '#wcagStaticHelp';
  if (staticHelpWasOpen) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  setView(staticHelpWasOpen ? 'reveal' : 'primary');
  if (settingsInitiallyOpen) toggleSettings();
  fields.Foreground.input.readOnly = false;
  fields.Background.input.readOnly = false;
  primary.setAttribute('aria-busy', 'false');
}

const root = document.querySelector<HTMLElement>('#wcagContrast');
if (root) {
  const controller = new AbortController();
  let copy: ContrastCopy | undefined;
  try {
    copy = JSON.parse(root.querySelector('#wcagCopyData')?.textContent ?? '') as ContrastCopy;
    boot(root, copy, controller.signal);
  } catch {
    controller.abort();
    root.dataset.presentationState = 'degraded';
    root.dataset.presentationMode = 'inline';
    root.dataset.presentationDegraded = 'initialization';
    root.querySelector('#wcagPrimary')?.setAttribute('aria-busy', 'false');
    const exit = root.querySelector('#wcagExit');
    exit?.setAttribute('aria-controls', 'wcagStaticHelp');
    const live = root.querySelector('#wcagLive');
    if (live) live.textContent = copy?.initializationFailed ?? root.querySelector('#wcagStaticHelp p')?.textContent ?? '';
  }
}
