import { observeField, holds } from './observer';
import { render } from 'preact';
import { activeOn, cutOff, isConfigured, DEFAULT_SETTINGS, nextWake, send } from '../core/storage';
import type { Settings } from '../core/types';
import { applyBuddyPrefs } from '../ui/buddy/runner';
import componentsCss from '../ui/components.css?inline';
import { installFonts } from '../ui/fonts';
import tokensCss from '../ui/tokens.css?inline';
import { closeCard, closePanel, closePill, focusFirstCard, openCard, openPanel } from './actions';
import { CaretCard, markAtCaret } from './caret';
import contentCss from './content.css?inline';
import {
  deepActiveElement, fieldFor, fieldVisible, forceCheckable, selectionIn, spanRects, suppressSpellcheck, textInk, visibleBox, type Field, type Ink,
} from './geometry';
import {
  type Box, type BuddyKind, buddySpot, inkPad, intersects, MAX_PROBED_RECTS, MAX_PROBES, pointVisible, samplePoints, UNDERLINE_DROP,
  visibleParts,
} from './layout';
import { FieldSession } from './session';
import { store } from './store';
import { flaggedAt } from './text';
import { App } from './ui/App';
import { keepWorkerAwake, sendAgain } from './worker';

/*
  The page controller. It follows focus to find the field being edited, keeps one
  FieldSession per field, measures underlines before each render, and turns mouse,
  keyboard and selection events into store changes. All UI lives in one shadow root.

  Flagged words open nothing on hover; they highlight. A click on one, or a
  selection that overlaps one, opens its card. Other selections get the toolbar.
*/

const SELECTION_DELAY = 250;
const MAX_SELECTION = 4000;

let host: HTMLElement | null = null;
let listening: AbortController | null = null;
let lastContextTarget: EventTarget | null = null;
const sessions = new WeakMap<Field, FieldSession>();
let stopWatching: (() => void) | undefined;

const siteOn = (s: Settings) => activeOn(s, location.hostname);

/**
 * The caret resting in a flagged word opens its card after a short pause. Focus
 * stays in the field and Tab stays the page's; the check-page shortcut is how the
 * keyboard moves into the card.
 */
const caretCard = new CaretCard({
  lookup() {
    const session = store.session;
    if (!session) return undefined;
    const sel = selectionIn(session.el, session.model);
    if (!sel || sel.start !== sel.end) return undefined;
    return markAtCaret(session.suggestions, sel)?.id ?? null;
  },
  openId: () => store.card?.id ?? null,
  open: openCard,
  close: closeCard,
  enabled() {
    const session = store.session;
    if (!session || !listening || !siteOn(store.settings) || store.pill) return false;
    // A card asked for from the keyboard is about to take focus; the caret has no say in it.
    if (store.card?.focus) return false;
    // Only while the user is in the field itself, not in a card, the assistant or another page.
    return document.hasFocus() && !inOwnUi(document.activeElement) && fieldFor(deepActiveElement()) === session.el;
  },
});

/** A pause on this page ends on its own: look again then. */
let wakeTimer: ReturnType<typeof setTimeout> | undefined;
function wakeLater(s: Settings) {
  clearTimeout(wakeTimer);
  const at = nextWake(s, location.hostname);
  // setTimeout caps at about 24.8 days; a longer pause is looked at again then.
  if (at !== null) wakeTimer = setTimeout(() => void reloadSettings().then(paintButton), Math.min(Math.max(at - Date.now(), 0) + 250, 2 ** 31 - 1));
}

/** The toolbar button shows whether grammarfree is on for this page; only the top page reports. */
const paintButton = () => {
  if (window === window.top) void send({ type: 'paint-button' });
};

export function mountChecker() {
  void init();
}

async function init() {
  store.onBeforeRender(measure);
  // Everything that saves a change sits in the card, the toolbar or the assistant.
  const holdWorker = () => keepWorkerAwake(!document.hidden && !!(store.card || store.toolbar || store.panel.open));
  store.subscribe(holdWorker);
  // Frames stop in a hidden page, so the store says nothing then.
  document.addEventListener('visibilitychange', holdWorker);
  // The keyboard shortcut reaches every frame; only the one with focus answers.
  chrome.runtime.onMessage.addListener((msg: { type?: string }) => {
    if (msg?.type === 'gf:settings-changed') { void reloadSettings(); return; }
    if (msg?.type === 'gf:check-on-demand') {
      if (!listening) return;
      const target = fieldFor(lastContextTarget, { force: true }) ?? fieldFor(deepActiveElement(), { force: true });
      lastContextTarget = null;
      if (!target) return;
      forceCheckable(target);
      activate(target);
      const session = store.session;
      if (!session) return;
      session.recheck();
      if (!focusFirstCard()) {
        store.panelFocus = true;
        openPanel('review');
      }
      return;
    }
    if (msg?.type !== 'gf:open-assistant' && msg?.type !== 'gf:check-page') return;
    if (!listening || !document.hasFocus() || document.activeElement instanceof HTMLIFrameElement) return;
    const field = fieldFor(deepActiveElement());
    if (msg.type === 'gf:check-page') {
      // From the field with a card open, move into that card.
      if (store.card && !inOwnUi(document.activeElement)) {
        store.card.focus = true;
        store.update();
        return;
      }
      // Check the field again now, then open its first card, or the assistant when it has none yet.
      if (field) activate(field);
      const session = store.session;
      if (!session) return;
      session.recheck();
      if (!focusFirstCard()) {
        store.panelFocus = true;
        openPanel('review');
      }
      return;
    }
    if (store.panel.open) return closePanel();
    if (field) activate(field);
    ensureUi();
    store.panelFocus = true;
    openPanel('review');
  });
  await reloadSettings();
  paintButton();
}

let settingsRead = 0;
async function reloadSettings() {
  const prev = store.settings;
  const read = ++settingsRead;
  const result = await sendAgain({ type: 'get-content-settings' });
  if (read !== settingsRead || !result.ok) return;
  const next = { ...DEFAULT_SETTINGS, ...result.data };
  store.settings = next;
  if (host) applyBuddyPrefs(host, next.buddy);
  wakeLater(next);
  // The worker repaints the tabs it knows by itself. It is told this site only when it is switched off or paused,
  // and not when an erase has just switched it back on.
  if (siteOn(prev) && !siteOn(next)) paintButton();
  if (!siteOn(next)) return stop();
  if (!listening) return start();
  const changed = (k: keyof Settings) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]);
  const affectsChecks: (keyof Settings)[] = ['provider', 'goals', 'dialect', 'categories', 'strictness', 'writingHelpers', 'localChecks', 'aiChecks'];
  const rerun = prev.providerRevision !== next.providerRevision || affectsChecks.some(changed);
  // Added words are filtered out on merge, but a removed one has to be checked again to be flagged.
  const kept = new Set(next.dictionary);
  const refresh = !rerun && prev.dictionary.some((w) => !kept.has(w));
  const session = store.session;
  if (!session) return store.update();
  syncSpellcheckSuppression(session.el);
  if (rerun) session.recheck();
  else if (refresh) session.refresh();
  else session.remerge();
}

function syncSpellcheckSuppression(el: Field) {
  const s = store.settings;
  const active = siteOn(s) && s.suppressNativeSpellcheck && ((s.localChecks && !store.session?.foreign) || (s.aiChecks && isConfigured(s)));
  suppressSpellcheck(el, active);
}

function start() {
  listening = new AbortController();
  const signal = listening.signal;
  const capture = { capture: true, signal };
  document.addEventListener('focusin', onFocusIn, capture);
  document.addEventListener('focusout', onFocusOut, capture);
  document.addEventListener('contextmenu', onContextMenu, capture);
  document.addEventListener('input', onInput, capture);
  document.addEventListener('mousemove', onMouseMove, { ...capture, passive: true });
  document.addEventListener('mousedown', onMouseDown, capture);
  document.addEventListener('mouseup', onMouseUp, capture);
  document.addEventListener('keydown', onKeyDown, capture);
  document.addEventListener('keyup', onKeyUp, capture);
  document.addEventListener('selectionchange', onSelectionChange, capture);
  window.addEventListener('blur', onWindowBlur, { signal });
  document.addEventListener('visibilitychange', onVisibilityChange, { signal });
  // Leaving the page stops its check; coming back to it with the Back button starts one again.
  window.addEventListener('pagehide', () => store.session?.pause(), { signal });
  window.addEventListener('pageshow', (e) => { if (e.persisted) store.session?.resume(); }, { signal });
  const field = fieldFor(deepActiveElement());
  if (field) activate(field);
}

function stop() {
  listening?.abort();
  listening = null;
  clearTimeout(selectionTimer);
  caretCard.cancel();
  store.done = false;
  deactivate();
  closePill();
  store.panel.open = false;
  store.card = null;
  store.toolbar = null;
  store.update();
}

// ---- UI host ------------------------------------------------------------------------

function ensureUi() {
  if (host) {
    if (!host.isConnected) document.documentElement.append(host);
    return;
  }
  installFonts();
  host = document.createElement('grammarfree-ui');
  host.setAttribute('style', 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;');
  // Custom properties survive `all:initial`, so the buddy's paper can ride on the host.
  applyBuddyPrefs(host, store.settings.buddy);
  const shadow = host.attachShadow({ mode: 'open' });
  const css = tokensCss + componentsCss + contentCss;
  try {
    // Constructed sheets are not subject to the page's style CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    shadow.append(style);
  }
  const root = document.createElement('div');
  root.className = 'root';
  shadow.append(root);
  // Keys typed into our own inputs must not trigger the page's keyboard shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress', 'input'] as const) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  document.documentElement.append(host);
  render(<App />, root);
}

const inOwnUi = (target: EventTarget | null) => host !== null && target === host;

// ---- Sessions ------------------------------------------------------------------------

function activate(el: Field) {
  // Updated before anything was drawn here: our fonts are out of reach and nothing can be checked, so leave the page be.
  if (!host && cutOff()) return stop();
  ensureUi();
  store.focused = true;
  if (store.session?.el === el) return store.invalidateGeometry();
  deactivate();
  let session = sessions.get(el);
  if (session) {
    session.sync();
    session.resume();
  } else {
    sessions.set(el, (session = new FieldSession(el)));
    const made = session;
    made.onMarks = () => {
      if (store.session !== made) return;
      // Chrome's own spellcheck comes back for a language only it can read.
      syncSpellcheckSuppression(el);
      caretCard.marksChanged();
    };
  }
  store.session = session;
  syncSpellcheckSuppression(el);
  store.surface = surfaceOf(el);
  store.card = null;
  store.toolbar = null;
  store.tone = null;
  store.highlight = null;
  store.hover = null;
  store.panel.expanded = null;
  stopWatching = observeField(el, session, textChanged);
  store.invalidateGeometry();
}

function deactivate() {
  stopWatching?.();
  stopWatching = undefined;
  caretCard.cancel();
  if (store.session) suppressSpellcheck(store.session.el, false);
  // A check queued for this field must not go out once another field takes over or the site is switched off.
  store.session?.pause();
  store.session = null;
  store.rects = new Map();
  store.drops = new Map();
  store.box = null;
  store.buddy = null;
  store.caret = null;
  store.hover = null;
}

/** Light text means a dark field, whatever the OS theme says. */
function surfaceOf(el: Element): 'light' | 'dark' {
  const m = getComputedStyle(el).color.match(/^rgba?\(([^)]+)\)/);
  if (!m) return 'light';
  const [r = 0, g = 0, b = 0] = m[1]!.split(/[\s,/]+/).map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? 'dark' : 'light';
}

// ---- Measuring -----------------------------------------------------------------------

/** Elements stacked at a point, topmost first, in the field's own tree (it may sit in a shadow root). */
function stackAt(el: Field): (x: number, y: number) => Element[] {
  const root = el.getRootNode();
  const tree = root instanceof ShadowRoot || root instanceof Document ? root : document;
  return (x, y) => tree.elementsFromPoint(x, y);
}

/**
 * Cut underlines where another element covers them (a sticky header, a dropdown,
 * a dialog). Points along each rect are probed and only the stretches that show
 * the field are kept; our own UI counts as transparent. The first rects get a
 * probe every 60px or so, later ones one each, and past the budget rects are
 * kept unprobed, so long fields stay cheap.
 */
function uncovered(el: Field, rects: Map<string, DOMRect[]>, drops: Map<string, number[]>, box: Box) {
  const at = stackAt(el);
  const isOwn = (t: Element) => t === host;
  const isField = (t: Element) => t === el || el.contains(t);
  const out = { rects: new Map<string, DOMRect[]>(), drops: new Map<string, number[]>() };
  let rectsProbed = 0;
  let probes = 0;
  for (const [id, list] of rects) {
    const kept: DOMRect[] = [];
    const keptDrops: number[] = [];
    const from = drops.get(id);
    for (let i = 0; i < list.length; i++) {
      const r = list[i]!;
      const drop = from?.[i] ?? UNDERLINE_DROP;
      if (probes >= MAX_PROBES) {
        kept.push(r);
        keptDrops.push(drop);
        continue;
      }
      const points = samplePoints(r, box, rectsProbed++ < MAX_PROBED_RECTS ? 6 : 1);
      probes += points.length;
      const seen = points.map((p) => pointVisible(at(p.x, p.y), isOwn, isField));
      for (const p of visibleParts(r, points, seen)) {
        kept.push(new DOMRect(p.left, p.top, p.right - p.left, p.bottom - p.top));
        keptDrops.push(drop);
      }
    }
    if (!kept.length) continue;
    out.rects.set(id, kept);
    out.drops.set(id, keptDrops);
  }
  return out;
}

/** How far in from the field's right edge text can reach the buddy's spots, padding and all. */
const BUDDY_ZONE = 96;

/** Loose words (text not wrapped in an element of its own) looked through per container. */
const MAX_LOOSE_TEXTS = 40;

/**
 * Whether `t`'s own loose words reach into `b`, including any written straight
 * into its shadow root. Too many to look through counts as yes.
 */
function wordsIn(t: Element, b: Box, range: Range): boolean {
  let n = 0;
  for (const list of [t.childNodes, t.shadowRoot?.childNodes ?? []]) {
    for (const c of list) {
      if (c.nodeType !== Node.TEXT_NODE || !(c as Text).data.trim()) continue;
      if (++n > MAX_LOOSE_TEXTS) return true;
      range.selectNodeContents(c);
      for (const r of range.getClientRects()) if (intersects(r, b)) return true;
    }
  }
  return false;
}

/**
 * The buddy's place by the field, off its text and out of the way of what is
 * being typed: the lines near the field's right edge and the next letter or so
 * past the caret count as text. Inside the field a spot must show the field;
 * outside it, only the bare background around the field, never a neighbour or
 * words written straight into a container the field shares with them.
 */
function placeBuddy(el: Field, box: Box, lines: Box[] | null, caret: Ink['caret']) {
  // Sized to the field: a single line keeps it small, a roomy field gets the full-size buddy.
  const h = box.bottom - box.top;
  const size = h < 48 ? 22 : h < 120 ? 28 : 34;
  const em = parseFloat(getComputedStyle(el).fontSize) || 16;
  const pad = inkPad(em);
  // Too much text to measure: take the whole field as written on.
  const ink: Box[] = lines ?? [box];
  if (caret && intersects(caret, box)) {
    // The next letter typed lands past the caret, leftwards in right-to-left text.
    const x = caret.left;
    const ahead = caret.ahead < 0 ? { left: x - em, right: x + 2 } : { left: x - 2, right: x + em };
    ink.push({ ...ahead, top: caret.top, bottom: caret.bottom });
  }
  const at = stackAt(el);
  const isOwn = (t: Element) => t === host;
  // The topmost element at a point, looking into open shadow roots: a component's
  // own text (a unit, a counter) is reported as the component until looked inside.
  const topAt = (x: number, y: number) => {
    let t = at(x, y).find((t) => !isOwn(t));
    for (let depth = 0; t?.shadowRoot && depth < 8; depth++) {
      const inner = t.shadowRoot.elementsFromPoint(x, y).find((e) => !isOwn(e));
      if (!inner || inner === t) break;
      t = inner;
    }
    return t;
  };
  const isPasswordManagerUi = (t: Element) => {
    const tag = t.tagName.toLowerCase();
    if (tag.includes('1password') || tag.includes('lastpass') || tag.includes('dashlane') || tag.includes('bitwarden') || tag.includes('nordpass')) return true;
    return t.hasAttribute('data-lastpass-icon-root') || t.hasAttribute('data-dashlane-rid') || t.hasAttribute('data-1p-ignore');
  };
  /** Nearest ancestor card/surface with a visible border or overflow clip, so an outside buddy never crosses a card boundary. */
  const cardBoundary = (() => {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      const hasRightBorder = (parseFloat(cs.borderRightWidth) || 0) >= 0.5 && cs.borderRightStyle !== 'none' && cs.borderRightColor !== 'rgba(0, 0, 0, 0)';
      const clips = cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowX === 'auto' || cs.overflowX === 'scroll';
      if (hasRightBorder || clips) return p.getBoundingClientRect();
    }
    return null;
  })();
  const range = document.createRange();
  const blocked = (b: Box, kind: BuddyKind) => {
    const mid = { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
    if (kind === 'corner' || kind === 'top') {
      const stack = at(mid.x, mid.y);
      if (stack.some((t) => !isOwn(t) && isPasswordManagerUi(t))) return true;
      return !pointVisible(stack, isOwn, (t) => holds(el, t));
    }
    if (kind === 'outside' && cardBoundary && b.right > cardBoundary.right - 2) return true;
    const points = [mid, { x: b.left + 3, y: b.top + 3 }, { x: b.right - 3, y: b.bottom - 3 }];
    const hits = new Set<Element>();
    for (const p of points) {
      const t = topAt(p.x, p.y);
      if (!t || isPasswordManagerUi(t)) return true;
      if (holds(el, t)) {
        // The field's own words spilling out past its side are still its words.
        if (kind === 'outside' && t !== el) return true;
        continue;
      }
      if (!holds(t, el)) return true;
      hits.add(t);
    }
    // Showing a container of the field is not enough: its own words may sit right there.
    const near = { left: b.left - 2, top: b.top - 2, right: b.right + 2, bottom: b.bottom + 2 };
    for (const t of hits) if (wordsIn(t, near, range)) return true;
    return false;
  };
  const frame = el.getBoundingClientRect();
  const count = store.session?.suggestions.length ?? 0;
  const spot = buddySpot(box, size, {
    tagged: count > 0,
    ink, pad, prev: store.buddy?.kind, frame, viewport: { w: innerWidth, h: innerHeight }, blocked,
  });
  return spot && { ...spot, size };
}

/** Runs before every render: drop a removed field, then measure its underlines and the buddy's place. */
function measure() {
  const session = store.session;
  if (!session) return;
  const el = session.el;
  if (!el.isConnected) {
    deactivate();
    store.card = null;
    store.toolbar = null;
    return;
  }
  const vb = fieldVisible(el) ? visibleBox(el) : null;
  if (!vb || vb.width <= 0 || vb.height <= 0) {
    store.box = null;
    store.rects = new Map();
    store.drops = new Map();
    store.buddy = null;
    store.caret = null;
    return;
  }
  const box: Box = { left: vb.left, top: vb.top, right: vb.right, bottom: vb.bottom };
  store.box = box;
  const drops = new Map<string, number[]>();
  const shown = uncovered(el, spanRects(el, session.model, session.suggestions, box, drops), drops, box);
  store.rects = shown.rects;
  store.drops = shown.drops;
  // The buddy's spots all sit within a few dozen pixels of the field's right edge.
  const ink = textInk(el, session.model, { ...box, left: box.right - BUDDY_ZONE });
  const caret = store.focused ? ink.caret : null;
  store.caret = caret && { x: caret.left, y: (caret.top + caret.bottom) / 2 };
  store.buddy = placeBuddy(el, box, ink.lines, caret);
}



function textChanged() {
  store.card = null;
  store.hover = null;
  store.highlight = store.panel.open ? store.highlight : null;
  store.toolbar = null;
  closePill();
  store.update();
}

// ---- Focus and typing ------------------------------------------------------------------

function onContextMenu(e: MouseEvent) {
  if (inOwnUi(e.target)) return;
  lastContextTarget = e.composedPath()[0] ?? e.target;
}

function unfocusField() {
  caretCard.cancel();
  const changed = store.focused || !!store.card || !!store.toolbar || !!store.pill;
  if (!changed) return;
  store.focused = false;
  store.card = null;
  store.toolbar = null;
  store.hover = null;
  if (!store.panel.open) store.highlight = null;
  closePill();
  store.invalidateGeometry();
}

function refreshFocus() {
  if (document.activeElement && inOwnUi(document.activeElement)) return;
  const field = fieldFor(deepActiveElement());
  if (field) return activate(field);
  unfocusField();
}

function onWindowBlur() {
  unfocusField();
}

function onVisibilityChange() {
  if (document.hidden) unfocusField();
}

function onFocusIn() {
  refreshFocus();
}

function onFocusOut() {
  // activeElement is only settled once the focus change has finished.
  setTimeout(refreshFocus, 0);
}

function onInput(e: Event) {
  if (inOwnUi(e.target)) return;
  const field = fieldFor(e.composedPath()[0] ?? e.target);
  if (!field) return;
  if (store.session?.el !== field) activate(field);
  if (store.session?.sync()) textChanged();
  caretCard.moved();
}

// ---- Pointer -------------------------------------------------------------------------------

/** The flagged word under a point, if it shows in the field. */
function hitTest(x: number, y: number): string | null {
  const box = store.box;
  if (!box || x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  for (const [id, rects] of store.rects) {
    for (const r of rects) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom + 4) return id;
  }
  return null;
}

/** The word under the mouse only highlights; it opens nothing. */
function onMouseMove(e: MouseEvent) {
  if (!store.session) return;
  const id = inOwnUi(e.target) ? null : hitTest(e.clientX, e.clientY);
  if (id === store.hover) return;
  store.hover = id;
  store.update();
}

/** The flagged word a mousedown landed on, opened on mouseup so the caret still lands where the user clicked. */
let pressed: string | null = null;

function onMouseDown(e: MouseEvent) {
  if (inOwnUi(e.target)) return;
  closePill();
  const id = store.session ? hitTest(e.clientX, e.clientY) : null;
  pressed = id;
  if (store.card && store.card.id !== id) closeCard();
  if (store.toolbar && store.toolbar.phase !== 'menu') {
    store.toolbar = null;
    store.update();
  }
}

function onMouseUp(e: MouseEvent) {
  const id = pressed;
  pressed = null;
  if (id && hitTest(e.clientX, e.clientY) === id) {
    const session = store.session;
    const sel = session && selectionIn(session.el, session.model);
    if (!sel || sel.start === sel.end) {
      clearTimeout(selectionTimer);
      openCard(id, { clicked: true });
      return;
    }
  }
  selectionSoon();
}

// ---- Keyboard --------------------------------------------------------------------------------

/**
 * Our UI comes last in the page's Tab order, so Tab from the page's last field would land in the
 * card or on the buddy. Both sit out while the browser handles this key, right after its event.
 */
function sitOutTab() {
  const ours = host?.shadowRoot?.querySelectorAll<HTMLElement>('.card, .corner') ?? [];
  for (const el of ours) el.inert = true;
  setTimeout(() => { for (const el of ours) el.inert = false; });
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Tab' && !inOwnUi(e.target)) {
    // Tab moves into a card the user clicked open, where Enter accepts and Delete dismisses.
    if (store.card?.clicked && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      store.card.focus = true;
      store.update();
      return;
    }
    // Any other Tab is the page's.
    sitOutTab();
  }
  if (e.key !== 'Escape') {
    // Typing is the next interaction; the "Changed to" pill has done its job.
    if (store.pill && !inOwnUi(e.target)) closePill();
    return;
  }
  // The pill is only a notice, so Escape still goes on to the page (a dialog the field sits in, say).
  closePill();
  if (store.card || store.toolbar) {
    const s = store.session;
    const sel = s && selectionIn(s.el, s.model);
    escaped = s && sel && sel.start !== sel.end ? { el: s.el, ...sel, text: s.text } : null;
  }
  if (store.card) {
    // Not again until the caret has left this word and come back.
    caretCard.escaped(store.card.id);
    // Escape from inside the card goes back to typing where the user left off.
    const back = inOwnUi(e.target) ? store.session?.el : null;
    closeCard();
    back?.focus({ preventScroll: true });
  } else if (store.toolbar) {
    store.toolbar = null;
    store.update();
  } else if (store.panel.open) closePanel();
  else return;
  e.preventDefault();
  e.stopPropagation();
}

// ---- Selection: a card for flagged words, the toolbar for the rest ----------------------------

let selectionTimer: ReturnType<typeof setTimeout> | undefined;
/** A selection whose card or toolbar Escape put away; it stays away until the field, selection or text changes. */
let escaped: { el: Field; start: number; end: number; text: string } | null = null;

/** Whether the selection Escape put away is still the one in the active field. */
function stillEscaped(): boolean {
  const s = store.session;
  if (!escaped || !s || s.el !== escaped.el || s.text !== escaped.text) return false;
  const sel = selectionIn(s.el, s.model);
  return !!sel && sel.start === escaped.start && sel.end === escaped.end;
}

function onKeyUp() {
  selectionSoon();
  caretCard.moved();
}

function selectionSoon() {
  clearTimeout(selectionTimer);
  // Nothing to evaluate until a field is being checked; this keeps selecting text on an ordinary page free.
  if (!store.session) return;
  selectionTimer = setTimeout(evaluateSelection, SELECTION_DELAY);
}

/** Checked on every change, not after the debounce, so changing the selection and changing it back still counts. */
function onSelectionChange() {
  if (store.focused && !inOwnUi(document.activeElement)) store.invalidateGeometry();
  if (escaped && !stillEscaped()) escaped = null;
  selectionSoon();
  caretCard.moved();
}

function closeMenu() {
  if (store.toolbar?.phase !== 'menu') return;
  store.toolbar = null;
  store.update();
}

function evaluateSelection() {
  const session = store.session;
  if (!session || (document.activeElement && inOwnUi(document.activeElement))) return;
  if (fieldFor(deepActiveElement()) !== session.el) return closeMenu();
  if (session.sync()) textChanged();
  if (escaped && !stillEscaped()) escaped = null;
  const sel = selectionIn(session.el, session.model);
  if (!sel || sel.start === sel.end || escaped) return closeMenu();
  // Selecting a flagged word (a double-click, a drag) opens its card, like clicking it.
  // A wider selection gets the toolbar, even if it takes in flagged words.
  const flagged = flaggedAt(session.suggestions, sel, session.text);
  if (flagged) {
    if (store.card?.id !== flagged.id) openCard(flagged.id);
    return;
  }
  const original = session.text.slice(sel.start, sel.end);
  if (!store.settings.selectionToolbar || !original.trim() || original.length > MAX_SELECTION || !isConfigured(store.settings)) return closeMenu();
  const t = store.toolbar;
  if (t && t.start === sel.start && t.end === sel.end) return;
  if (store.card) store.card = null;
  store.highlight = store.panel.open ? store.highlight : null;
  store.toolbar = { start: sel.start, end: sel.end, original, source: session.text, phase: 'menu', more: false };
  store.update();
}
