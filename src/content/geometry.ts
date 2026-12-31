import { addPiece, type Box, cutToScroller, fieldDrawable, intersectBoxes, intersects, MAX_RECTS, type Piece, underlineDrop } from './layout';
import { editableRange, insertAtSelection, selectRange, slateEditor } from './edit';
import { adapterFor } from './sites';
import { offsetOf, pointAt, readEditable, runsIn, type TextModel, trimSpan } from './text';

export type Field = HTMLTextAreaElement | HTMLInputElement | HTMLElement;
export type Span = { id: string; start: number; end: number };

export const isTextControl = (el: Field): el is HTMLTextAreaElement | HTMLInputElement =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;

const INPUT_TYPES = new Set(['', 'text']);

/** Fields whose native browser spellcheck grammarfree temporarily hid so underlines aren't drawn twice. */
const suppressedSpellcheck = new WeakMap<AttrNode, string | null>();

export function suppressSpellcheck(el: Field, suppress: boolean): void {
  if (suppress) {
    if (suppressedSpellcheck.has(el)) return;
    suppressedSpellcheck.set(el, el.getAttribute('spellcheck'));
    el.spellcheck = false;
  } else {
    if (!suppressedSpellcheck.has(el)) return;
    const prev = suppressedSpellcheck.get(el);
    suppressedSpellcheck.delete(el);
    if (prev === null || prev === undefined) el.removeAttribute('spellcheck');
    else el.setAttribute('spellcheck', prev);
  }
}

/** Fields explicitly forced on by the user via right-click "Check with grammarfree". */
const forcedFields = new WeakSet<AttrNode>();

export function forceCheckable(el: Field): void {
  forcedFields.add(el);
}

/**
 * Autocomplete tokens for personal identity, contact details, addresses, credentials
 * and payment fields — never prose, and often owned by 1Password / browser autofill.
 */
const SKIPPED_AUTOCOMPLETE = /^(?:name|honorific-prefix|given-name|additional-name|family-name|honorific-suffix|nickname|username|new-password|current-password|one-time-code|organization(?:-title)?|street-address|address-line[1-3]|address-level[1-4]|country(?:-name)?|postal-code|cc-[a-z-]+|bday(?:-(?:day|month|year))?|sex|tel(?:-[a-z-]+)?|url|email|impp|webauthn)$/i;

/**
 * Non-prose single-line field names / ids / labels: search/find/filter boxes, command palettes,
 * usernames/logins, person names, addresses, phones, payment codes, URLs, slugs, tags, API keys.
 * Prose fields like subject, message, comment, title, bio, or "How can we help?" stay checkable.
 */
const SKIPPED_FIELD_HINT = /(?:^|[-_\s.])(?:first|last|full|middle|given|family|sur|user|nick|display|contact|your|support|author|company|org(?:anization)?|repo(?:sitory)?|file|branch)[-_\s.]?name\b|(?:^|[-_\s.])(?:search|find|filter|query|lookup|command|cmd|jump|goto|username|login|userid|user[-_]?id|account[-_]?id|handle|slug|email|e-mail|phone|tel(?:ephone)?|mobile|cell|fax|street|address|addr|city|town|state|province|region|zip(?:code)?|postal|postcode|country|ssn|tax[-_]?id|iban|routing|bic|swift|card[-_]?num|cc[-_]?num|cvv|cvc|expir(?:y|ation)|otp|totp|mfa|2fa|verification[-_]?code|passcode|pin|coupon|promo(?:code)?|voucher|website|homepage|url|domain|host(?:name)?|port|captcha|api[-_]?key|token|secret|sku|tags?|path|folder|branch|commit)(?:\b|[-_\s.]|$)/i;

const SKIPPED_INPUTMODE = new Set(['numeric', 'decimal', 'tel', 'email', 'url', 'search']);

const PASSWORD_MANAGER_ATTRS = [
  'data-1p-ignore',
  'data-com-onepassword-filled',
  'data-bwignore',
  'data-lpignore',
  'data-dashlane-rid',
  'data-dashlane-classification',
  'data-lastpass-icon-root',
  'data-np-autofill-field-type',
];

/** The checkable field for an event target, or null. With `force`, or once forced, skips heuristic filters (right-click on demand). */
export function fieldFor(target: EventTarget | null, opts?: { force?: boolean }): Field | null {
  if (!(target instanceof HTMLElement)) return null;
  let el: HTMLElement = target;
  const force = opts?.force || forcedFields.has(el);
  if (isTextControl(el) && (el.readOnly || el.disabled || (el instanceof HTMLInputElement && !INPUT_TYPES.has(el.type) && !(force && el.type === 'search')))) return null;
  const site = adapterFor()?.field?.(el);
  if (site === null && !force) return null;
  if (site) return force || checkable(site) ? site : null;
  if (!isTextControl(el)) {
    if (!el.isContentEditable) return null;
    // The editing host is the outermost contenteditable ancestor.
    while (el.parentElement?.isContentEditable) el = el.parentElement;
  }
  return force || checkable(el) ? el : null;
}

type AttrNode = { getAttribute(name: string): string | null; parentElement: AttrNode | null; tagName?: string };

/** The closest data-grammarfree="on" or "off" on the field or an ancestor, which is the site owner's choice. */
export function ownerChoice(el: AttrNode): 'on' | 'off' | null {
  for (let n: AttrNode | null = el; n; n = n.parentElement) {
    const v = n.getAttribute('data-grammarfree');
    if (v === 'on' || v === 'off') return v;
  }
  return null;
}

function insideSearchLandmark(el: AttrNode): boolean {
  for (let n: AttrNode | null = el.parentElement; n; n = n.parentElement) {
    if (n.getAttribute('role') === 'search') return true;
    if (n.tagName?.toUpperCase() === 'SEARCH') return true;
  }
  return false;
}

/** Whether a single-line input looks like a search, command, identity, address, phone, payment, or autofill field. */
export function isNonProseInput(el: AttrNode): boolean {
  const tag = el.tagName?.toUpperCase();
  const isInput = tag === 'INPUT' || (typeof HTMLInputElement !== 'undefined' && el instanceof HTMLInputElement);
  const ac = el.getAttribute('autocomplete');
  if (ac) {
    for (const token of ac.trim().split(/\s+/)) {
      if (SKIPPED_AUTOCOMPLETE.test(token)) return true;
    }
  }
  for (const attr of PASSWORD_MANAGER_ATTRS) {
    if (el.getAttribute(attr) !== null) return true;
  }
  const role = el.getAttribute('role');
  if (role === 'combobox' || role === 'searchbox' || role === 'spinbutton') return true;
  if (!isInput) return false;
  if (insideSearchLandmark(el)) return true;
  const ariaAuto = el.getAttribute('aria-autocomplete');
  if (ariaAuto === 'list' || ariaAuto === 'both') return true;
  const hasPopup = el.getAttribute('aria-haspopup');
  if (hasPopup === 'listbox' || hasPopup === 'menu') return true;
  const inputMode = el.getAttribute('inputmode')?.toLowerCase();
  if (inputMode && SKIPPED_INPUTMODE.has(inputMode)) return true;
  if (typeof HTMLInputElement !== 'undefined' && el instanceof HTMLInputElement) {
    if (el.maxLength > 0 && el.maxLength <= 28) return true;
    const width = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().width : 0;
    if (width > 0 && width < 150) return true;
  }
  const hints = [
    el.getAttribute('name'),
    el.getAttribute('id'),
    el.getAttribute('aria-label'),
    el.getAttribute('placeholder'),
    el.getAttribute('data-testid'),
  ].filter((v): v is string => !!v && v.trim().length > 0);
  for (const h of hints) {
    if (/^\s*(?:name|q)\s*$/i.test(h)) return true;
    if (SKIPPED_FIELD_HINT.test(h)) return true;
  }
  return false;
}

/**
 * Whether to check a field. Right-click forced fields and data-grammarfree="on" always pass;
 * otherwise fields that opt out of spellcheck, other writing assistants, or look like
 * search/command/identity/autofill inputs are left alone.
 */
export function checkable(el: AttrNode): boolean {
  if (forcedFields.has(el)) return true;
  const choice = ownerChoice(el);
  if (choice) return choice === 'on';
  if (el.getAttribute('spellcheck') === 'false' && !suppressedSpellcheck.has(el)) return false; // code editors and the like
  if (el.getAttribute('data-gramm') === 'false' || el.getAttribute('data-enable-grammarly') === 'false') return false;
  if (isNonProseInput(el)) return false;
  return true;
}

/** Field text. Rich editors also return a model mapping offsets to text nodes. */
export function readField(el: Field): { text: string; model: TextModel | null } {
  if (fieldFor(el) !== el) return { text: '', model: null };
  if (isTextControl(el)) return { text: el.value, model: null };
  const site = adapterFor();
  const model = site?.read?.(el) ?? readEditable(el, site?.skip);
  return { text: model.text, model };
}

// ---- Textarea and input layout -------------------------------------------------

const MIRROR_PROPS = [
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopStyle', 'borderRightStyle',
  'borderBottomStyle', 'borderLeftStyle', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontStyle',
  'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontFamily', 'fontFeatureSettings', 'fontVariationSettings',
  'fontOpticalSizing', 'fontSizeAdjust', 'fontKerning', 'textRendering', 'lineHeight', 'textAlign', 'textTransform',
  'textIndent', 'letterSpacing', 'wordSpacing', 'wordBreak', 'lineBreak', 'hyphens', 'tabSize', 'direction', 'writingMode',
] as const;

export function mirrorStyleKey(style: CSSStyleDeclaration): string {
  return MIRROR_PROPS.map(p => style[p]).join('\u0001');
}

type Cached = { key: string; rects: Map<string, DOMRect[]> };
const layoutCache = new WeakMap<Element, Cached>();

/**
 * The control's border box at its fractional size: offsetWidth rounds, and a
 * mirror half a pixel wider can fit a word the control wraps. A transformed
 * control's rect is scaled, so it keeps the rounded size.
 */
function borderBox(el: HTMLElement): { width: number; height: number } {
  const r = el.getBoundingClientRect();
  const exact = Math.abs(r.width - el.offsetWidth) < 1 && Math.abs(r.height - el.offsetHeight) < 1;
  return exact ? { width: r.width, height: r.height } : { width: el.offsetWidth, height: el.offsetHeight };
}

/** Rects of each span relative to the control's unscrolled border box, measured in one mirror. */
function measureControl(el: HTMLTextAreaElement | HTMLInputElement, spans: Span[]): Map<string, DOMRect[]> {
  const cs = getComputedStyle(el);
  const mirror = document.createElement('div');
  for (const p of MIRROR_PROPS) (mirror.style as any)[p] = cs[p];
  const isInput = el instanceof HTMLInputElement;
  // The control's own border box, with its scrollbar (classic or thin) taken out of
  // the text's width as padding, so lines wrap where the control wraps them.
  const { width, height } = borderBox(el);
  const gutter = width - el.clientWidth - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
  // clientWidth is rounded, so a gutter under a pixel is rounding, not a scrollbar.
  const scrollbar = gutter >= 1 ? gutter : 0;
  const side = cs.direction === 'rtl' ? 'paddingLeft' : 'paddingRight';
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '-10000px', visibility: 'hidden', pointerEvents: 'none',
    boxSizing: 'border-box', width: `${width}px`, height: `${height}px`, overflow: 'hidden',
    [side]: `${(parseFloat(cs[side]) || 0) + scrollbar}px`,
    whiteSpace: isInput ? 'pre' : 'pre-wrap', overflowWrap: 'break-word', borderColor: 'transparent',
  });
  if (isInput) {
    // Inputs centre one line vertically; a line box as tall as the content box does the same.
    const inner = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    mirror.style.lineHeight = `${inner}px`;
    mirror.style.overflow = 'hidden';
  }
  const text = el.value;
  const marks: [string, HTMLSpanElement][] = [];
  let pos = 0;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const start = Math.max(s.start, pos);
    if (s.end <= start) continue;
    mirror.append(text.slice(pos, start));
    const span = document.createElement('span');
    span.textContent = text.slice(start, s.end);
    mirror.append(span);
    marks.push([s.id, span]);
    pos = s.end;
  }
  mirror.append(text.slice(pos) + (text.endsWith('\n') ? ' ' : ''));
  document.documentElement.append(mirror);
  const base = mirror.getBoundingClientRect();
  const out = new Map<string, DOMRect[]>();
  for (const [id, span] of marks) {
    out.set(
      id,
      [...span.getClientRects()]
        .filter((r) => r.width > 0.5)
        .map((r) => new DOMRect(r.left - base.left, r.top - base.top, r.width, r.height)),
    );
  }
  mirror.remove();
  return out;
}

function controlRects(el: HTMLTextAreaElement | HTMLInputElement, spans: Span[], cache = layoutCache): Map<string, DOMRect[]> {
  const cs = getComputedStyle(el);
  const key = [
    el.value, borderBox(el).width, el.clientWidth, el.clientHeight, mirrorStyleKey(cs),
    spans.map((s) => `${s.id}:${s.start}:${s.end}`).join(','),
  ].join('\u0000');
  let cached = cache.get(el);
  if (cached?.key !== key) {
    cached = { key, rects: measureControl(el, spans) };
    cache.set(el, cached);
  }
  const box = el.getBoundingClientRect();
  const out = new Map<string, DOMRect[]>();
  for (const [id, rects] of cached.rects) {
    out.set(id, rects.map((r) => new DOMRect(box.left + r.left - el.scrollLeft, box.top + r.top - el.scrollTop, r.width, r.height)));
  }
  return out;
}

// ---- Baselines -------------------------------------------------------------------

/** Everything that changes which glyphs are drawn, or at what size, and so the descent. */
const DESCENT_PROPS = [
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontFamily', 'fontSizeAdjust',
  'fontFeatureSettings', 'fontVariationSettings', 'fontOpticalSizing',
] as const;
const descents = new Map<string, number>();
let fontsWatched = false;

/**
 * How far a text rect in this element's font reaches below the baseline. Rects
 * from ranges and from the mirror run from the font's ascent to its descent, so
 * this is what puts an underline at the same depth under the letters in any font.
 */
function descentOf(cs: CSSStyleDeclaration): number {
  const key = DESCENT_PROPS.map((p) => cs[p]).join('|');
  let d = descents.get(key);
  if (d !== undefined) return d;
  if (!fontsWatched) {
    fontsWatched = true;
    // A web font that finishes loading changes the metrics.
    document.fonts?.addEventListener('loadingdone', () => descents.clear());
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'all:initial;position:fixed;top:0;left:-10000px;visibility:hidden;white-space:nowrap';
  for (const p of DESCENT_PROPS) (probe.style as any)[p] = cs[p];
  const text = document.createElement('span');
  text.style.cssText = 'all:unset';
  text.textContent = 'Hg';
  // An empty inline-block sits with its foot on the baseline.
  const baseline = document.createElement('span');
  baseline.style.cssText = 'all:unset;display:inline-block;width:0;height:0;vertical-align:baseline';
  probe.append(text, baseline);
  document.documentElement.append(probe);
  d = Math.max(0, text.getBoundingClientRect().bottom - baseline.getBoundingClientRect().top);
  probe.remove();
  descents.set(key, d);
  return d;
}

/** Where underlines start under text in this element, from the foot of its rects. */
function dropFor(el: Element): number {
  const cs = getComputedStyle(el);
  return underlineDrop(descentOf(cs), parseFloat(cs.fontSize) || 16);
}

// ---- Clipping --------------------------------------------------------------------

/** The part of the viewport where the field's text is actually visible. */
export function visibleBox(el: Field): DOMRect {
  const r = el.getBoundingClientRect();
  // Inside the border, so marks never draw over the field's own frame.
  let left = r.left + el.clientLeft;
  let top = r.top + el.clientTop;
  let right = left + (el.clientWidth || r.width);
  let bottom = top + (el.clientHeight || r.height);
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const pr = p.getBoundingClientRect();
    left = Math.max(left, pr.left);
    top = Math.max(top, pr.top);
    right = Math.min(right, pr.right);
    bottom = Math.min(bottom, pr.bottom);
  }
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, innerWidth);
  bottom = Math.min(bottom, innerHeight);
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

/** Whether the browser renders the field at all: it has size, and is not hidden or fully transparent. */
export function fieldVisible(el: Field): boolean {
  const r = el.getBoundingClientRect();
  const visible = typeof el.checkVisibility === 'function'
    ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true } as CheckVisibilityOptions)
    : undefined;
  return fieldDrawable(r, visible);
}

const scrolls = (cs: CSSStyleDeclaration) => cs.overflowX !== 'visible' || cs.overflowY !== 'visible';

/** The padding box of an element, where its scrolled content shows. */
function clientBox(p: Element): Box {
  const r = p.getBoundingClientRect();
  const left = r.left + p.clientLeft;
  const top = r.top + p.clientTop;
  return { left, top, right: left + (p.clientWidth || r.width), bottom: top + (p.clientHeight || r.height) };
}

/**
 * The visible area for text inside a rich editor: the field's visible box, cut
 * by any scrolling container inside the editor (code blocks, tables).
 */
function innerClip(p: Element | null, el: Element, box: Box, cache: Map<Element, Box>): Box {
  if (!p || p === el || !el.contains(p)) return box;
  const hit = cache.get(p);
  if (hit) return hit;
  let clip = innerClip(p.parentElement, el, box, cache);
  if (scrolls(getComputedStyle(p))) clip = intersectBoxes(clip, clientBox(p));
  cache.set(p, clip);
  return clip;
}

/** Rects that show at least partly in `clip`; cut to an inner scroller's edges (the field's own edge clips when drawn). */
function keepVisible(rects: Iterable<DOMRect>, clip: Box, box: Box, budget: { n: number }, drop: number): DOMRect[] {
  const out: DOMRect[] = [];
  const inner = clip !== box;
  for (const r of rects) {
    if (budget.n <= 0) break;
    if (r.width <= 0.5 || !intersects(r, clip)) continue;
    budget.n--;
    if (!inner) out.push(r);
    else {
      const c = cutToScroller(r, clip, drop);
      if (c) out.push(new DOMRect(c.left, c.top, c.right - c.left, c.bottom - c.top));
    }
  }
  return out;
}

/**
 * Viewport rects for each span that show at least partly inside `box`, the
 * field's visible box. They are not cut to it: the marks layer clips to the box,
 * so a partly scrolled-out word is cut at the field's edge. Capped for long fields.
 * Spaces at a span's ends are left out, so its underline stops at the words, and
 * `drops` gets where the underline starts under each of a span's rects
 * (`underlineDrop`): rich text is measured run by run, since a bold word, a link
 * or a smaller font in the middle of a span has its own baseline depth.
 */
export function spanRects(
  el: Field,
  model: TextModel | null,
  spans: Span[],
  box: Box = visibleBox(el),
  drops?: Map<string, number[]>,
): Map<string, DOMRect[]> {
  const out = new Map<string, DOMRect[]>();
  if (box.right - box.left <= 0 || box.bottom - box.top <= 0 || !spans.length) return out;
  const budget = { n: MAX_RECTS };
  const text = model ? model.text : (el as HTMLTextAreaElement).value ?? '';
  const trimmed = spans.map((s) => ({ id: s.id, ...trimSpan(text, s.start, s.end) }));
  if (isTextControl(el)) {
    const drop = dropFor(el);
    for (const [id, rects] of controlRects(el, trimmed)) {
      const kept = keepVisible(rects, box, box, budget, drop);
      if (!kept.length) continue;
      out.set(id, kept);
      drops?.set(id, kept.map(() => drop));
    }
    return out;
  }
  if (!model) return out;
  const clips = new Map<Element, Box>();
  const dropsByParent = new Map<Element, number>();
  const range = document.createRange();
  for (const s of trimmed) {
    if (budget.n <= 0) break;
    const pieces: Piece[] = [];
    for (const run of runsIn(model, s.start, s.end)) {
      if (budget.n <= 0) break;
      const parent = run.node.parentElement ?? el;
      let drop = dropsByParent.get(parent);
      if (drop === undefined) dropsByParent.set(parent, (drop = dropFor(parent)));
      range.setStart(run.node, run.start);
      range.setEnd(run.node, run.end);
      const clip = innerClip(parent, el, box, clips);
      for (const r of keepVisible(range.getClientRects(), clip, box, budget, drop)) addPiece(pieces, r, drop);
    }
    if (!pieces.length) continue;
    out.set(s.id, pieces.map(({ box: b }) => new DOMRect(b.left, b.top, b.right - b.left, b.bottom - b.top)));
    drops?.set(s.id, pieces.map((p) => p.drop));
  }
  return out;
}

// ---- Where the text is ------------------------------------------------------------

/** Past this many characters, text nodes or line rects, a field's lines are not measured for the buddy. */
const MAX_INK_CHARS = 20_000;
const MAX_INK_NODES = 3000;
const MAX_INK_RECTS = 4000;
const inkCache = new WeakMap<Element, Cached>();
/**
 * A rich editor's line rects relative to its content's origin (so its own scrolling
 * keeps them), for one text model (a new one comes with every edit) and layout.
 */
const richInk = new WeakMap<Element, { model: TextModel; key: string; rects: Box[] | null }>();
/** Things in a rich editor that take room on a line without being text: emoji pictures, inline icons. */
const REPLACED = 'img, svg, video, canvas, iframe, object, embed';

/** Measure a rich editor's lines afresh next time: something inside it scrolled or restyled. */
export function forgetInk(el: Element) {
  richInk.delete(el);
}

export type Ink = {
  /** Viewport rects of the lines of text inside the zone asked for, or null when there is too much text to measure. */
  lines: Box[] | null;
  /**
   * The caret, a zero-width box as tall as its line, while the selection is collapsed
   * and measurable, and which way along the line the next letter typed lands.
   */
  caret: (Box & { ahead: 1 | -1 }) | null;
};

const RTL_LETTER = /[֐-ࣿיִ-﷿ﹰ-ﻼ\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/**
 * Whether text runs right to left at a letter: a strong letter (Hebrew, Arabic,
 * Latin...) runs its script's way, and anything else (a space, a digit, a mark)
 * the way of the text around it.
 */
function runsRtl(ch: string | undefined, around: Element): boolean {
  if (ch && RTL_LETTER.test(ch)) return true;
  if (ch && /\p{L}/u.test(ch)) return false;
  return getComputedStyle(around).direction === 'rtl';
}

/**
 * Where the field's text is, so the buddy can keep off it: its lines inside
 * `zone` and the caret. A textarea or input is laid out in one mirror (cached
 * until the text, caret or size changes); a rich editor's text nodes are
 * measured once per edit and layout, relative to the field, then moved with it.
 */
export function textInk(el: Field, model: TextModel | null, zone: Box): Ink {
  if (isTextControl(el)) return controlInk(el, zone);
  return { lines: richLines(el, model, zone), caret: richCaret(el) };
}

function controlInk(el: HTMLTextAreaElement | HTMLInputElement, zone: Box): Ink {
  const text = el.value;
  const n = text.length;
  if (!n) return { lines: [], caret: emptyCaret(el) };
  if (n > MAX_INK_CHARS) return { lines: null, caret: null };
  // The letter before the caret (or after it, at the start of a line) is measured on
  // its own, so its edge gives the caret in the same pass as the lines.
  const pos = el.selectionStart === el.selectionEnd ? el.selectionStart : null;
  const before = pos != null && pos > 0 && text[pos - 1] !== '\n';
  const after = pos != null && !before && pos < n && text[pos] !== '\n';
  const c0 = pos == null ? n : before ? pos - 1 : pos;
  const c1 = pos == null ? n : before || after ? c0 + 1 : c0;
  const spans: Span[] = [
    { id: 'a', start: 0, end: c0 },
    { id: 'c', start: c0, end: c1 },
    { id: 'b', start: c1, end: n },
  ].filter((s) => s.end > s.start);
  const rects = controlRects(el, spans, inkCache);
  const lines = [...(rects.get('a') ?? []), ...(rects.get('c') ?? []), ...(rects.get('b') ?? [])].filter((r) => intersects(r, zone));
  const at = before ? rects.get('c')?.at(-1) : after ? rects.get('c')?.[0] : undefined;
  // The caret is on the edge of the letter that faces it: the letter before it ends at
  // its right in left-to-right text and at its left in right-to-left text.
  const rtl = runsRtl(text[c0], el);
  const x = at && (before !== rtl ? at.right : at.left);
  if (!at || x == null) return { lines, caret: null };
  return { lines, caret: { left: x, top: at.top, right: x, bottom: at.bottom, ahead: rtl ? -1 : 1 } };
}

/**
 * Where the caret waits in an empty control when its lines start on the right (it is
 * right-aligned, or runs right to left), since the first letters typed land there,
 * under the corner. Null when they start on the left, well away from it.
 */
function emptyCaret(el: HTMLTextAreaElement | HTMLInputElement): Ink['caret'] {
  const cs = getComputedStyle(el);
  const rtl = cs.direction === 'rtl';
  const align = cs.textAlign;
  const right = align === 'right' || (align === 'end' ? !rtl : rtl && align !== 'left' && align !== 'center');
  if (!right) return null;
  const r = el.getBoundingClientRect();
  const px = (v: string) => parseFloat(v) || 0;
  const x = r.right - px(cs.borderRightWidth) - px(cs.paddingRight);
  const top = r.top + px(cs.borderTopWidth) + px(cs.paddingTop);
  const bottom = r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom);
  const line = Math.min(px(cs.lineHeight) || px(cs.fontSize) * 1.25, bottom - top);
  // An input centres its one line; a textarea starts at the top.
  const from = el instanceof HTMLInputElement ? (top + bottom - line) / 2 : top;
  return { left: x, top: from, right: x, bottom: from + line, ahead: -1 };
}

/** Rounded to a 64th of a pixel, so subpixel noise between frames does not count as a move. */
const snap = (n: number) => Math.round(n * 64) / 64;

/**
 * Where a rich editor's first and last letters are, relative to its content. A restyle
 * from outside the editor (its alignment, its font) moves its words without an edit or
 * a change of size, and these move with them.
 */
function ends(model: TextModel, x: number, y: number, range: Range): number[] {
  const out: number[] = [];
  const mark = (node: Text, i: number) => {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const r = range.getBoundingClientRect();
    out.push(snap(r.left - x), snap(r.top - y), snap(r.width));
  };
  const first = model.nodes.find((n) => /\S/.test(n.data));
  if (!first) return out;
  mark(first, first.data.search(/\S/));
  let last = first;
  for (const n of model.nodes) if (/\S/.test(n.data)) last = n;
  mark(last, last.data.trimEnd().length - 1);
  return out;
}

function richLines(el: Field, model: TextModel | null, zone: Box): Box[] | null {
  if (!model) return [];
  if (model.text.length > MAX_INK_CHARS || model.nodes.length > MAX_INK_NODES) return null;
  const at = el.getBoundingClientRect();
  // The content's origin on screen: the editor scrolling itself moves it, not the rects.
  const x = at.left - el.scrollLeft;
  const y = at.top - el.scrollTop;
  const range = document.createRange();
  const key = [snap(at.width), snap(at.height), el.scrollWidth, el.scrollHeight, ...ends(model, x, y, range)].join(' ');
  let cached = richInk.get(el);
  if (cached?.model !== model || cached.key !== key) {
    let rects: Box[] | null = [];
    const add = (r: DOMRect) => {
      if (!rects) return;
      if (rects.length >= MAX_INK_RECTS) rects = null;
      else rects.push({ left: r.left - x, top: r.top - y, right: r.right - x, bottom: r.bottom - y });
    };
    for (const node of model.nodes) {
      if (!rects) break;
      if (!node.data.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 0.5) add(r);
    }
    for (const thing of el.querySelectorAll(REPLACED)) {
      if (!rects) break;
      const r = thing.getBoundingClientRect();
      if (r.width > 0.5 && r.height > 0.5) add(r);
    }
    cached = { model, key, rects };
    richInk.set(el, cached);
  }
  if (!cached.rects) return null;
  const out: Box[] = [];
  for (const r of cached.rects) {
    const v = { left: r.left + x, top: r.top + y, right: r.right + x, bottom: r.bottom + y };
    if (intersects(v, zone)) out.push(v);
  }
  return out;
}

function richCaret(el: Field): Ink['caret'] {
  const sel = getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  if (!el.contains(node)) return null;
  const r = range.getClientRects()[0];
  if (!r || r.height <= 0) return null;
  // The browser places the caret itself; which way typing goes follows the letter beside it.
  const text = node.nodeType === Node.TEXT_NODE ? (node as Text).data : '';
  const ch = text[range.startOffset - 1] ?? text[range.startOffset];
  const rtl = runsRtl(ch, node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement ?? el);
  return { left: r.left, top: r.top, right: r.left, bottom: r.bottom, ahead: rtl ? -1 : 1 };
}

/** Viewport rects for one range, measured fresh so the marks' cache is left alone (selections). */
export function rangeRects(el: Field, model: TextModel | null, start: number, end: number): DOMRect[] {
  const box = visibleBox(el);
  if (isTextControl(el)) {
    const b = el.getBoundingClientRect();
    return (measureControl(el, [{ id: 'r', start, end }]).get('r') ?? [])
      .map((r) => new DOMRect(b.left + r.left - el.scrollLeft, b.top + r.top - el.scrollTop, r.width, r.height))
      .filter((r) => intersects(r, box));
  }
  const range = model && editableRange(model, start, end);
  return range ? [...range.getClientRects()].filter((r) => r.width > 0.5 && intersects(r, box)) : [];
}

/** The field's selection as text offsets, or null when it is not inside the field. */
export function selectionIn(el: Field, model: TextModel | null): { start: number; end: number } | null {
  if (isTextControl(el)) {
    if (el.selectionStart == null || el.selectionEnd == null) return null;
    return { start: el.selectionStart, end: el.selectionEnd };
  }
  const sel = getSelection();
  if (!model || !sel?.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.commonAncestorContainer)) return null;
  return { start: offsetOf(model, r.startContainer, r.startOffset), end: offsetOf(model, r.endContainer, r.endOffset) };
}

/** The focused element, looking inside shadow roots. */
export function deepActiveElement(): Element | null {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

// ---- Editing ---------------------------------------------------------------------

/** How long an editor that redraws after the event gets to show a change it took. */
const REDRAW_MS = 1000;
const redrawing = new WeakSet<Element>();

/** A change to `el` is still waiting to show. Another made now would be worked out from text about to go. */
export const editPending = (el: Element) => redrawing.has(el);

/** `then(value)`, at once unless the value is still on its way, so edits that land at once stay synchronous. */
export const after = <T, R>(value: T | Promise<T>, then: (value: T) => R): R | Promise<R> =>
  value instanceof Promise ? value.then(then) : then(value);

/** Slate draws an empty paragraph with an invisible U+FEFF, which is not text the edit should have left. */
export const sameText = (a: string, b: string) => a.replace(/\uFEFF/g, '') === b.replace(/\uFEFF/g, '');

/**
 * Put `text` in place of [start, end) of the field, and say whether the field then reads as it should.
 * A promise only for an editor that redraws later (Slate).
 */
export function editField(
  session: { el: Field; text: string; sync(force?: boolean): boolean },
  start: number,
  end: number,
  text: string,
): boolean | Promise<boolean> {
  const { el } = session;
  const before = session.text;
  if (redrawing.has(el) || !el.isConnected || readField(el).text !== before || start < 0 || end < start || end > before.length) return false;
  const expected = before.slice(0, start) + text + before.slice(end);
  if (expected === before) return false;
  const applied = replaceRange(el, start, end, text, before);
  if (applied && !isTextControl(el) && slateEditor(el) && !sameText(readField(el).text, expected)) {
    redrawing.add(el);
    return redrawn(el, expected).then((shown) => {
      redrawing.delete(el);
      if (el.isConnected) session.sync(true);
      return shown;
    });
  }
  session.sync(true);
  return applied && sameText(session.text, expected);
}

/**
 * Resolves true once the field reads `expected`. False if it never does in time, or the field has gone.
 * Only watches: nothing is written, so nothing the person types meanwhile is touched.
 */
function redrawn(el: HTMLElement, expected: string): Promise<boolean> {
  const shown = () => el.isConnected && sameText(readField(el).text, expected);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      watch.disconnect();
      clearTimeout(timer);
      resolve(ok);
    };
    const watch = new MutationObserver(() => shown() && done(true));
    const timer = setTimeout(() => done(shown()), REDRAW_MS);
    watch.observe(el, { subtree: true, childList: true, characterData: true });
  });
}

/** Replace [start, end) of the field's text. Returns false if the editor refused. */
export function replaceRange(el: Field, start: number, end: number, text: string, beforeFocus = readField(el).text): boolean {
  if (fieldFor(el) !== el) return false;
  el.focus({ preventScroll: true });
  const { model, text: current } = readField(el);
  if (fieldFor(el) !== el || current !== beforeFocus || start < 0 || end < start || end > current.length) return false;
  if (isTextControl(el)) {
    const before = el.value;
    el.setSelectionRange(start, end);
    if (insertAtSelection(text, false)) return true;
    if (el.value !== before) return false;
    el.setRangeText(text, start, end, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return true;
  }
  if (!model) return false;
  const site = adapterFor()?.replace?.(el, start, end, text, model);
  if (site !== undefined) return site;
  return selectRange(model, start, end, el) && insertAtSelection(text, true);
}

/** Scroll a textarea so [start, end) is in view; rich editors use the DOM. */
export function revealRange(el: Field, model: TextModel | null, start: number, end: number) {
  if (isTextControl(el)) {
    const rel = measureControl(el, [{ id: 'r', start, end }]).get('r')?.[0];
    if (rel && (rel.top < el.scrollTop || rel.bottom > el.scrollTop + el.clientHeight)) {
      el.scrollTop = Math.max(0, rel.top - el.clientHeight / 3);
    }
    el.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (!model) return;
  const node = pointAt(model, start)?.node.parentElement;
  node?.scrollIntoView({ block: 'nearest' });
}
