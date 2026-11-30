import presentation from '../../data/tool-presentation/http-status.json';
import {
  catalogs, categories, defaultStatus, entries, entryId, formatResponse, formatStatus,
  lookupStatus, parseFragment, parseQuery, searchCatalog, statusCategory,
  type Catalog, type Category, type Entry, type QueryError,
} from '../lib/http-status';
import type { HttpStatusCopy, HttpStatusLocale } from '../lib/http-status-i18n';

type View = 'primary' | 'reveal' | 'settingsOpen' | 'fullscreen';
type CatalogState = { query: string; selected: string | null };
type StatusError = QueryError | 'invalidFragment';
const shortcuts = new Map(Object.entries(presentation.interaction.shortcuts));

function loadLocale(root: HTMLElement): HttpStatusLocale | null {
  try {
    const data: HttpStatusLocale = JSON.parse(root.querySelector('#hsData')?.textContent ?? '');
    const validText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
    if (!presentation.i18n.requiredKeys.every(key => validText(data.copy[key as keyof HttpStatusCopy])) ||
        !categories.every(key => validText(data.copy[key]))) return null;
    for (const entry of entries.status) {
      const row = data.status[entry.code];
      if (!row || ![row.label, row.meaning, row.scenario, row.cause, row.advice].every(validText) ||
          !Array.isArray(row.aliases) || !row.aliases.every(validText)) return null;
    }
    for (const catalog of ['method', 'header'] as const) {
      for (const entry of entries[catalog]) {
        const row = data[catalog][entry.name];
        if (!row || !validText(row.label) || !validText(row.description)) return null;
      }
    }
    return data;
  } catch {
    return null;
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, text?: string, className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text: string, handler: () => void): HTMLButtonElement {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function init(root: HTMLElement, localized: HttpStatusLocale) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => {
    const node = root.querySelector<T>(`#hs${id}`);
    if (!node) throw new Error(`Missing HTTP reference element: ${id}`);
    return node;
  };
  const exit = get<HTMLAnchorElement>('Exit');
  const summary = get('StatusSummary');
  const search = get<HTMLInputElement>('Search');
  const form = get<HTMLFormElement>('Form');
  const filters = get<HTMLFieldSetElement>('Filters');
  const message = get('Message');
  const results = get('Results');
  const detail = get('Detail');
  const confirm = get<HTMLButtonElement>('Confirm');
  const settingsToggle = get<HTMLButtonElement>('SettingsToggle');
  const fullscreenToggle = get<HTMLButtonElement>('Fullscreen');
  const english = get<HTMLInputElement>('English');
  const copyFallback = get('CopyFallback');
  const manual = get<HTMLTextAreaElement>('Manual');
  const copyFeedback = get('CopyFeedback');
  const live = get('Live');
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-hs-catalog]')];
  const t = localized.copy;

  const state: Record<Catalog, CatalogState> = {
    status: { query: '', selected: String(defaultStatus) },
    method: { query: '', selected: 'GET' },
    header: { query: '', selected: 'ETag' },
  };
  let catalog: Catalog = 'status';
  let category: Category | 'all' = 'all';
  let fragmentError: StatusError | null = null;
  let lastFragment: string | null = null;
  let matches: Entry[] = [];
  let view: View = 'primary';
  let composing: Catalog | null = null;
  let showEnglish = true;
  let pointerRevealed = false;
  let settingsSource: 'primary' | 'reveal' = 'primary';
  let settingsFocus: HTMLElement | null = null;
  let fullscreenSource: 'primary' | 'reveal' = 'primary';
  let fullscreenFocus: HTMLElement | null = null;
  let fullscreenSequence = 0;
  let nativeRequest: number | null = null;
  let nativeOwner = false;
  let copySequence = 0;
  const placeholder = { status: t.statusPlaceholder, method: t.methodPlaceholder, header: t.headerPlaceholder };

  function announce(text: string) {
    if (live.textContent !== text) live.textContent = text;
  }

  function resetCopy() {
    copySequence++;
    copyFallback.hidden = true;
    copyFeedback.hidden = true;
    copyFeedback.textContent = '';
    manual.value = '';
    delete root.dataset.presentationDegraded;
  }

  function clipboardButton(label: string, value: string): HTMLButtonElement {
    return button(label, () => { void copyText(value); });
  }

  async function copyText(value: string) {
    resetCopy();
    announce('');
    const sequence = copySequence;
    try {
      await navigator.clipboard.writeText(value);
      if (sequence !== copySequence) return;
      copyFeedback.textContent = t.copySuccess;
      copyFeedback.hidden = false;
      announce(t.copySuccess);
    } catch {
      if (sequence !== copySequence) return;
      root.dataset.presentationDegraded = 'clipboard';
      copyFallback.hidden = false;
      manual.value = value;
      manual.focus();
      manual.select();
      announce(t.manualCopy);
    }
  }

  const currentFragment = () => location.href.includes('#') ? location.href.slice(location.href.indexOf('#')) : '';
  function writeFragment(fragment: string, replace = false) {
    if (fragment === currentFragment()) return;
    const url = new URL(location.href);
    url.hash = fragment;
    history[replace ? 'replaceState' : 'pushState'](history.state, '', url);
    lastFragment = currentFragment();
  }

  function setView(next: View, mode: 'inline' | 'fullscreen' | 'fallback' = 'inline') {
    if (next !== view) resetCopy();
    if (next !== 'reveal') composing = null;
    view = next;
    root.dataset.presentationMode = mode;
    root.dataset.presentationState = view;
    const settings = view === 'settingsOpen';
    const reveal = view === 'reveal';
    exit.setAttribute('aria-label', reveal ? t.hideReference : settings ? t.closeSettings : t.showReference);
    exit.setAttribute('aria-controls', settings ? 'hsSettings' : 'hsReveal');
    exit.setAttribute('aria-expanded', String(reveal || settings));
    settingsToggle.setAttribute('aria-expanded', String(settings));
    fullscreenToggle.textContent = view === 'fullscreen' ? t.exitFullscreen : t.fullscreen;
    if (reveal) keepSelectedInView();
  }

  function navigateCatalog(next: Catalog) {
    if (catalog !== next) {
      catalog = next;
      composing = null;
      resetCopy();
    }
    search.value = state[catalog].query;
    search.placeholder = placeholder[catalog];
    filters.hidden = catalog !== 'status';
    for (const radio of filters.querySelectorAll('input')) radio.checked = radio.value === category;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.hsCatalog === catalog));
    render();
  }

  function searchMatches(target: Catalog) {
    return searchCatalog(target, state[target].query, category, localized[target]);
  }

  function relatedSelection(target: Catalog, id: string) {
    const found = searchMatches(target);
    if (found.kind !== 'results' || !found.entries.some(entry => entryId(entry) === id) || (target === 'status' && fragmentError)) {
      state[target].query = '';
      if (target === 'status') category = 'all';
    }
    if (target === 'status') {
      fragmentError = null;
      writeFragment(`#${id}`);
    }
    state[target].selected = id;
    navigateCatalog(target);
    detail.querySelector('h2')?.focus();
  }

  function restoreFragment(initial = false) {
    const fragment = currentFragment();
    if (fragment === lastFragment) return;
    lastFragment = fragment;
    const parsed = parseFragment(fragment);
    fragmentError = parsed.kind === 'invalid' ? 'invalidFragment' : parsed.kind === 'unknown' ? 'unknownCode' : null;
    const id = parsed.kind === 'found' ? String(parsed.entry.code) : fragmentError ? null : String(defaultStatus);
    const filtered = searchMatches('status');
    if (id === null || filtered.kind !== 'results' || !filtered.entries.some(entry => entryId(entry) === id)) {
      category = 'all';
      state.status.query = '';
    }
    state.status.selected = id;
    navigateCatalog('status');
    if (parsed.kind === 'anchor' && parsed.id === 'hsStatic') {
      writeFragment('', true);
      setView('reveal');
      if (initial) search.focus();
    }
  }

  function keepSelectedInView() {
    const selected = results.querySelector<HTMLElement>('[aria-current="true"]');
    if (!selected || view !== 'reveal') return;
    const top = selected.offsetTop;
    const bottom = top + selected.offsetHeight;
    if (top < results.scrollTop) results.scrollTop = top;
    else if (bottom > results.scrollTop + results.clientHeight) results.scrollTop = bottom - results.clientHeight;
  }

  function updateSummary() {
    const status = lookupStatus(Number(state.status.selected));
    summary.textContent = status.kind === 'found' ? formatStatus(status.entry) : t.noSelection;
  }

  function render(editing = false) {
    resetCopy();
    const response = searchMatches(catalog);
    const error = (catalog === 'status' ? fragmentError : null) ?? (response.kind === 'error' ? response.error : null);
    matches = error || response.kind !== 'results' ? [] : response.entries;
    const current = state[catalog];
    const selected = matches.find(entry => entryId(entry) === current.selected) ?? matches[0];
    current.selected = selected ? entryId(selected) : null;
    if (editing && catalog === 'status' && currentFragment() !== `#${current.selected}`) {
      writeFragment('', true);
    }

    const badInput = error === 'invalidQuery' || error === 'queryTooLong' || error === 'codeRange';
    search.setAttribute('aria-invalid', String(badInput));
    const feedback = error ? t[error] : matches.length ? t.results.replace('{count}', String(matches.length)) : t.noMatches;
    message.textContent = feedback;
    message.toggleAttribute('data-error', Boolean(error));
    confirm.disabled = !matches.length;
    results.setAttribute('aria-label', t[catalog]);
    results.hidden = !matches.length;

    const focus = document.activeElement instanceof HTMLButtonElement && results.contains(document.activeElement)
      ? document.activeElement.dataset.hsEntry : null;
    const buttons = matches.map(entry => {
      const id = entryId(entry);
      const fields = localized[catalog][id];
      const option = button('code' in entry ? `${id} · ${fields.label}` : entry.name, () => confirmEntry(entry));
      option.dataset.hsEntry = id;
      if (selected === entry) option.setAttribute('aria-current', 'true');
      if ('code' in entry && showEnglish) option.append(element('span', entry.name, 'hs-entry-name'));
      const item = element('li');
      item.append(option);
      return { id, option, item };
    });
    results.replaceChildren(...buttons.map(row => row.item));
    if (focus) buttons.find(row => row.id === focus)?.option.focus({ preventScroll: true });
    keepSelectedInView();
    renderDetail(selected);
    updateSummary();
    announce(feedback);
  }

  function confirmEntry(entry: Entry | undefined) {
    if (!entry) return;
    state[catalog].selected = entryId(entry);
    if ('code' in entry) {
      fragmentError = null;
      writeFragment(`#${entry.code}`);
    }
    render();
  }

  function renderDetail(entry: Entry | undefined) {
    const wasOpen = detail.querySelector('details')?.open ?? false;
    detail.replaceChildren();
    detail.hidden = !entry;
    if (!entry) return;
    const id = entryId(entry);
    const title = element('h2', 'code' in entry ? `${id} ${entry.name}` : entry.name);
    title.id = 'hsDetailHeading';
    title.tabIndex = -1;
    detail.setAttribute('aria-labelledby', title.id);
    detail.append(title);
    const descriptions = element('dl');
    const describe = (label: string, ...content: (string | HTMLElement)[]) => {
      const dd = element('dd');
      for (const value of content) dd.append(typeof value === 'string' ? element('p', value) : value);
      descriptions.append(element('dt', label), dd);
    };
    const related = (target: Catalog, ids: readonly (string | number)[]) => {
      if (!ids.length) return;
      const group = element('div', undefined, 'hs-actions');
      for (const key of ids) group.append(button(String(key), () => relatedSelection(target, String(key))));
      describe(t[target], group);
    };

    if ('code' in entry) {
      const row = localized.status[id];
      const bucket = statusCategory(entry.code)!;
      detail.append(element('p', `${row.label} · ${bucket} ${t[bucket]}`));
      if (entry.registration !== 'current') detail.append(element('p', t[entry.registration]));
      describe(t.meaning, row.meaning);
      describe(t.scenario, row.scenario);
      describe(t.cause, row.cause);
      describe(t.advice, row.advice);
      if (entry.cache === 'inapplicable' || entry.cache === 'forbidden') describe(t.cache, t[entry.cache]);
      else describe(t.cache, t[entry.cache], t.cacheRules);
      if (entry.retry === 'none' || entry.retry === 'earlyData' || entry.code === 421) describe(t.retry, t[entry.retry]);
      else describe(t.retry, t[entry.retry], t.retryRules);
      related('method', entry.methods);
      related('header', entry.headers);
      detail.append(descriptions);
      const snippet = formatResponse(entry);
      if (snippet !== undefined) {
        const example = element('details');
        example.open = wasOpen;
        const pre = element('pre');
        pre.append(element('code', snippet));
        example.append(element('summary', t.example), pre, clipboardButton(t.copyExample, snippet));
        detail.append(example);
      }
      const link = new URL(location.pathname, location.origin);
      link.hash = id;
      detail.append(clipboardButton(t.copyLink, link.href));
    } else {
      const row = 'safe' in entry ? localized.method[id] : localized.header[id];
      detail.append(element('p', row.label));
      describe('safe' in entry ? t.scenario : t.meaning, row.description);
      if ('safe' in entry) {
        describe(t.safe, entry.safe ? t.yes : t.no);
        describe(t.idempotent, entry.idempotent ? t.yes : t.no);
      } else {
        describe(t.direction, t[entry.direction]);
        const values = entry.values.map(value => {
          const line = element('div', undefined, 'hs-value');
          const copyValue = clipboardButton(t.copyValue, value);
          copyValue.setAttribute('aria-label', `${t.copyValue} · ${value}`);
          line.append(element('code', value), copyValue);
          return line;
        });
        describe(t.values, ...values);
      }
      related('status', entry.codes);
      detail.append(descriptions);
      if ('safe' in entry) detail.append(element('p', t.methodSemantics));
      detail.append(clipboardButton(t.copyName, entry.name));
    }
    const source = element('a', t.source, 'hs-specification');
    source.href = entry.source;
    source.dataset.astroPrefetch = 'false';
    detail.append(source);
  }

  function updateQuery() {
    state[catalog].query = search.value;
    if (catalog === 'status') {
      fragmentError = null;
      if (parseQuery(catalog, search.value).kind === 'all') {
        category = 'all';
        state.status.selected = String(defaultStatus);
        for (const radio of filters.querySelectorAll('input')) radio.checked = radio.value === 'all';
      }
    }
    render(true);
  }

  function clearQuery() {
    search.value = '';
    if (catalog === 'status') writeFragment('', true);
    updateQuery();
    search.focus();
  }

  function restoreFocus(previous: HTMLElement | null) {
    if (previous?.isConnected && previous !== document.body && previous.getClientRects().length) previous.focus({ preventScroll: true });
    else (view === 'reveal' ? search : exit).focus({ preventScroll: true });
  }

  function toggleSettings() {
    if (view === 'settingsOpen') {
      setView(settingsSource);
      restoreFocus(settingsFocus);
    } else if (view !== 'fullscreen') {
      settingsSource = view;
      settingsFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setView('settingsOpen');
      english.focus();
    }
  }

  function leaveNativeFullscreen() {
    if (document.fullscreenElement !== root) return;
    try { void document.exitFullscreen().catch(() => {}); } catch { /* page layout already restored */ }
  }

  function closeFullscreen(openReference = false) {
    fullscreenSequence++;
    nativeOwner = false;
    setView(openReference ? 'reveal' : fullscreenSource);
    leaveNativeFullscreen();
    const previous = openReference || fullscreenSource === 'primary' ? exit : fullscreenFocus;
    restoreFocus(previous);
  }

  async function enterFullscreen() {
    if (view === 'settingsOpen' || view === 'fullscreen') return;
    fullscreenSource = view;
    fullscreenFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const sequence = ++fullscreenSequence;
    setView('fullscreen', 'fallback');
    exit.focus({ preventScroll: true });
    const reportFallback = () => {
      root.dataset.presentationDegraded = 'fullscreen';
      announce(t.fullscreenFallback);
    };
    if (nativeRequest !== null || typeof root.requestFullscreen !== 'function') {
      reportFallback();
      return;
    }

    nativeRequest = sequence;
    try {
      await root.requestFullscreen();
      if (document.fullscreenElement === root) syncFullscreen();
      else if (sequence === fullscreenSequence && !nativeOwner) reportFallback();
    } catch {
      if (sequence === fullscreenSequence) reportFallback();
    } finally {
      nativeRequest = null;
    }
  }

  function syncFullscreen() {
    if (document.fullscreenElement === root) {
      if (view !== 'fullscreen' || nativeRequest !== fullscreenSequence) {
        if (!nativeOwner) leaveNativeFullscreen();
        return;
      }
      nativeOwner = true;
      root.dataset.presentationMode = 'fullscreen';
    } else if (nativeOwner) {
      closeFullscreen();
    }
  }

  function closeReveal() {
    pointerRevealed = true;
    setView('primary');
    exit.focus({ preventScroll: true });
  }

  const clear = get('Clear');
  const closeSettings = get('CloseSettings');
  restoreFragment(true);
  setView(view);

  clear.addEventListener('click', clearQuery);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!composing) confirmEntry(matches[0]);
  });
  search.addEventListener('compositionstart', () => { composing = catalog; });
  search.addEventListener('compositionend', () => {
    if (composing === catalog) updateQuery();
    composing = null;
  });
  search.addEventListener('input', event => {
    if (!composing && !(event as InputEvent).isComposing && search.value !== state[catalog].query) updateQuery();
  });
  filters.addEventListener('change', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    category = input.value as Category | 'all';
    fragmentError = null;
    render(true);
  });

  for (const tab of tabs) tab.addEventListener('click', () => navigateCatalog(tab.dataset.hsCatalog as Catalog));
  settingsToggle.addEventListener('click', () => {
    toggleSettings();
    settingsFocus = settingsToggle;
  });
  closeSettings.addEventListener('click', toggleSettings);
  english.addEventListener('change', () => {
    showEnglish = english.checked;
    render();
  });
  fullscreenToggle.addEventListener('click', () => {
    void enterFullscreen();
    fullscreenFocus = fullscreenToggle;
  });

  exit.addEventListener('keydown', event => {
    if (event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) exit.click();
  });
  exit.addEventListener('click', event => {
    event.preventDefault();
    if (view === 'settingsOpen') toggleSettings();
    else if (view === 'fullscreen') closeFullscreen(true);
    else if (view === 'reveal') closeReveal();
    else {
      setView('reveal');
      search.focus();
    }
  });
  if (presentation.interaction.revealTriggers.includes('pointer')) {
    document.addEventListener('pointermove', event => {
      if (pointerRevealed || view !== 'primary' || event.pointerType !== 'mouse' ||
          (event.target instanceof Element && exit.contains(event.target))) return;
      pointerRevealed = true;
      setView('reveal');
    });
  }
  document.addEventListener('keydown', event => {
    if (event.isComposing || composing || event.defaultPrevented || event.altKey || event.shiftKey) return;
    const key = `${event.ctrlKey ? 'Control+' : ''}${event.metaKey ? 'Meta+' : ''}${event.key}`;
    const action = shortcuts.get(key);
    if (!action || event.repeat) return;
    if (action === 'search') {
      if (view === 'fullscreen') closeFullscreen(true);
      setView('reveal');
      search.focus();
    } else if (action === 'confirm') {
      if (view !== 'reveal') return;
      confirmEntry(matches[0]);
    } else if (action === 'settings') {
      toggleSettings();
    } else if (action === 'fullscreen') {
      if (view === 'fullscreen') closeFullscreen();
      else void enterFullscreen();
    } else if (action === 'exit') {
      if (view === 'fullscreen') closeFullscreen();
      else if (view === 'settingsOpen') toggleSettings();
      else if (view === 'reveal') closeReveal();
      else return;
    }
    event.preventDefault();
  });
  document.addEventListener('fullscreenchange', syncFullscreen);
  window.addEventListener('popstate', () => restoreFragment());
  window.addEventListener('hashchange', () => restoreFragment());

  for (const link of document.querySelectorAll<HTMLAnchorElement>('a')) link.dataset.astroPrefetch = 'false';
}

function start() {
  const root = document.querySelector<HTMLElement>(presentation.primary.root);
  if (!root) return;
  const localized = loadLocale(root);
  const summary = root.querySelector('#hsStatusSummary');
  const initialSummary = summary?.textContent ?? '';
  if (localized) {
    try {
      init(root, localized);
      return;
    } catch {
      if (summary) summary.textContent = initialSummary;
    }
  }
  root.dataset.presentationState = 'degraded';
  root.dataset.presentationDegraded = 'data';
  const live = root.querySelector('#hsLive');
  if (live) live.textContent = root.querySelector('#hsUnavailable')?.textContent ?? '';
}

start();
