import { matchesFilter } from './mood';
import { isClearFix } from '../core/local/map';
import { send, withWord } from '../core/storage';
import type { Category, QuickSet, Request, Result, ReviewFilter, RewriteMode, Suggestion } from '../core/types';
import { ruleName } from '../core/local/map';
import { CATEGORY_LABEL } from '../ui/components';
import { after, editField, editPending, isTextControl, readField, revealRange, sameText } from './geometry';
import { changeEntry, declineEntry, pushEntry, undoPlan, type HistoryEntry } from './history';
import type { Box } from './layout';
import { sendAgain } from './worker';
import { DONE_FOR } from './mood';
import { markOf, type FieldSession } from './session';
import { adapterFor } from './sites';
import { store, type Pill, type Tab, type Toolbar } from './store';
import { dismissKey, rebase, sentenceAround, successorAfterEdit } from './text';
import { undoAsOne } from './undo';

const find = (id: string) => store.session?.suggestions.find((s) => s.id === id);

// ---- History ------------------------------------------------------------------------

function record<E extends HistoryEntry<FieldSession['historyField']> | null>(e: E): E {
  if (e) store.history = pushEntry(store.history, e);
  return e;
}

/**
 * Replace [start, end) in the session's field and log it. The entry keeps the exact
 * span the edit left, so Undo can put the old text back. Null if the editor refused.
 * A promise where the editor redraws later.
 */
export function change(
  session: FieldSession,
  kind: 'fix' | 'rewrite' | 'synonym',
  start: number,
  end: number,
  text: string,
  shown: { before: string; after: string; category?: Category },
) {
  const old = session.text;
  const next = old.slice(0, start) + text + old.slice(end);
  return after(editField(session, start, end, text), (ok) => {
    if (!ok) return null;
    const asMade = sameText(session.text, next);
    // Don't immediately re-run AI on text grammarfree just changed — avoids endless nitpick loops.
    // Text typed while the editor redrew is not settled, and not part of this change.
    if (asMade) session.markSettled();
    void send({ type: 'accepted', category: shown.category });
    if (kind === 'rewrite') sent();
    // The field's own reading where it says the same, so Undo can find the span again.
    return record(changeEntry(kind, session.historyField, old, asMade ? session.text : next, shown));
  });
}

let doneTimer: ReturnType<typeof setTimeout> | undefined;

/** Show the buddy's "done" pose for a moment after a rewrite lands. */
function sent() {
  clearTimeout(doneTimer);
  store.celebrate();
  doneTimer = setTimeout(() => {
    store.done = false;
    store.update();
  }, DONE_FOR);
}

/** Apply one suggestion. Null if the text under it changed or the editor refused. */
function apply(s: Suggestion, replacement: string) {
  const session = store.session;
  if (!session) return null;
  session.sync();
  if (session.text.slice(s.start, s.end) !== s.original) {
    session.remerge();
    return null;
  }
  const changed = change(session, 'fix', s.start, s.end, replacement, { before: s.original, after: replacement, category: s.category });
  return after(changed, (entry) => {
    if (entry) {
      session.forget(s);
      // change() rebased before this, and a fix that only adds punctuation keeps its mark through a
      // rebase. Rebuild so the accepted suggestion cannot be accepted again.
      session.remerge();
    }
    return entry;
  });
}

/** In the panel, move on to the next suggestion after the one just handled. */
function advance(fromId: string) {
  const list = visibleInPanel();
  const i = list.findIndex((s) => s.id === fromId);
  store.panel.expanded = list[i + 1]?.id ?? list[i - 1]?.id ?? null;
}

/**
 * The suggestion the panel should open after `id` is handled, picked before the edit
 * rebases and rebuilds the list: the next row, else the one before it.
 */
function successorOf(id: string): Suggestion | null {
  const list = visibleInPanel();
  const i = list.findIndex((s) => s.id === id);
  return list[i + 1] ?? list[i - 1] ?? null;
}

/** Expand the successor picked beforehand once the edit has rebased and rebuilt the list. */
function expandSuccessor(next: Suggestion | null, edit: { start: number; end: number; delta: number }) {
  const list = visibleInPanel();
  store.panel.expanded = successorAfterEdit(list, next, edit)?.id ?? null;
}

/** Where the word for `id` is, so a pill can take the card's place. */
function anchorOf(id: string): Box | null {
  const r = store.rects.get(id)?.[0];
  return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
}

// ---- Pill -----------------------------------------------------------------------------

const PILL_MS = 4000;
let pillTimer: ReturnType<typeof setTimeout> | undefined;

export function showPill(p: Pill) {
  clearTimeout(pillTimer);
  store.pill = p;
  pillTimer = setTimeout(closePill, PILL_MS);
  store.update();
}

export function closePill() {
  clearTimeout(pillTimer);
  pillTimer = undefined;
  if (!store.pill) return;
  store.pill = null;
  store.update();
}

/**
 * Every save made on the page goes through here, to say so when it wasn't saved because grammarfree was
 * updated. This page can't reach the new version, so sending again can't help, and it may hold unsaved
 * text, so it is never reloaded for the person. The notice takes the place of the pill, if there is one.
 */
async function saved(answer: Promise<Result<unknown>>, anchor = store.pill?.anchor ?? null) {
  const res = await answer;
  if (res.ok || res.code !== 'updated') return;
  showPill({ anchor: store.pill?.anchor ?? anchor, tone: 'info', lead: 'Not saved: grammarfree was updated. Reload this page and try again' });
}

// ---- Suggestions ------------------------------------------------------------------------

/** Leave the card (or row) for `id` before acting on it. Returns where its word was if a card was open. */
function leave(id: string, successor?: () => void): Box | null {
  const fromCard = store.card?.id === id;
  const anchor = fromCard ? anchorOf(id) : null;
  if (store.panel.expanded === id) (successor ?? (() => advance(id)))();
  if (fromCard) store.card = null;
  if (store.highlight === id) store.highlight = null;
  return anchor;
}

export function accept(id: string, replacement?: string): boolean | Promise<boolean> {
  const session = store.session;
  const s = find(id);
  const rep = replacement ?? s?.replacements[0];
  if (!session || !s || rep === undefined || editPending(session.el)) return false;
  const anchorBefore = anchorOf(id);
  const next = store.panel.expanded === id ? successorOf(id) : null;
  const lengthBefore = session.text.length;
  return after(apply(s, rep), (entry) => {
    // The person may be in another field by the time the editor has redrawn: leave that one's card alone.
    if (store.session !== session) return false;
    if (!entry) {
      if (anchorBefore) showPill({ anchor: anchorBefore, tone: 'info', lead: "The text changed or this editor couldn't apply the change" });
      store.update();
      return false;
    }
    // The change itself is the confirmation. It went in through the editor, so ⌘Z / Ctrl+Z
    // takes it back, and the Done list in the assistant can too.
    leave(id, () => expandSuccessor(next, { start: s.start, end: s.end, delta: session.text.length - lengthBefore }));
    store.update();
    return true;
  });
}

export function dismiss(id: string) {
  const s = find(id);
  const session = store.session;
  if (!s || !session) return;
  const anchor = leave(id);
  const key = dismissKey(s);
  const marks = rememberDismissed(session, [key]);
  store.dismissed.add(key);
  void send({ type: 'dismissed', category: s.category, word: canLearn(s) ? s.original.trim() : undefined });
  const shown = { before: s.original, after: s.replacements[0] ?? s.original, category: s.category };
  const entry = record(declineEntry(session.historyField, shown, { dismissKey: key, marks }));
  session.remerge();
  if (anchor) showPill({ anchor, tone: 'dismissed', lead: 'Dismissed', entry: entry.id });
}

/**
 * Ask the worker to remember, for after a reload, every suggestion in the field
 * that dismissing `keys` hides. Call it before they leave the field's list.
 */
function rememberDismissed(session: FieldSession, keys: string[]) {
  const marks = session.suggestions.filter((s) => keys.includes(dismissKey(s))).map((s) => markOf(s, session.text));
  void saved(send({ type: 'remember', marks }));
  return marks;
}

/** Suggestions on this field like `s`: the same kind and title, so the same rule. */
export const alike = (s: Suggestion) => (store.session?.suggestions ?? []).filter((x) => x.category === s.category && x.title === s.title);

/** Dismiss every suggestion like this one in the field, as one step Undo can take back. */
export function dismissAllLike(id: string) {
  const s = find(id);
  const session = store.session;
  if (!s || !session) return;
  const all = alike(s);
  const anchor = leave(id);
  store.card = null;
  const keys = all.map(dismissKey);
  const marks = rememberDismissed(session, keys);
  for (const k of keys) store.dismissed.add(k);
  const entry = record(
    declineEntry(session.historyField, { before: s.title, after: s.title, category: s.category }, { dismissKey: keys[0]!, moreKeys: keys.slice(1), marks }),
  );
  session.remerge();
  if (anchor) showPill({ anchor, tone: 'dismissed', lead: `Dismissed ${all.length} like this`, entry: entry.id });
  store.update();
}

/**
 * Note a wrong suggestion in this browser's report log (Settings › Privacy can
 * export it), then dismiss it. Nothing is sent anywhere.
 */
export function reportFalsePositive(id: string) {
  const s = find(id);
  const session = store.session;
  if (!s || !session) return;
  void saved(send({
    type: 'report',
    report: {
      host: location.hostname,
      category: s.category,
      source: s.source,
      title: s.title,
      original: s.original,
      replacement: s.replacements[0] ?? '',
      context: sentenceAround(session.text, s.start, s.end).slice(0, 400),
    },
  }));
  const anchor = store.card?.id === id ? anchorOf(id) : null;
  dismiss(id);
  if (anchor) showPill({ anchor, tone: 'info', lead: 'Reported and dismissed. Saved in this browser only' });
}

/** Stop showing one kind of suggestion on this page, until reload or Restore. */
export function hideKind(category: Category) {
  const session = store.session;
  if (!session) return;
  const anchor = store.card ? anchorOf(store.card.id) : null;
  store.card = null;
  store.highlight = null;
  store.hiddenKinds.add(category);
  const label = CATEGORY_LABEL[category];
  const entry = record(declineEntry(session.historyField, { before: label, after: label, category }, { hidden: category }));
  session.remerge();
  if (anchor) showPill({ anchor, tone: 'dismissed', lead: `Hiding ${label.toLowerCase()} suggestions on this page`, entry: entry.id });
}

const setRuleOff = (rule: string, off: boolean) => {
  const rest = store.settings.rulesOff.filter((r) => r !== rule);
  // Optimistic: the worker writes it and the settings come back the same.
  store.settings = { ...store.settings, rulesOff: off ? [...rest, rule] : rest };
  void saved(send({ type: off ? 'rule-off' : 'rule-on', rule }));
};

/** Stop one Harper rule everywhere, until the user turns it back on in Settings or undoes it here. */
export function turnOffRule(id: string) {
  const s = find(id);
  const session = store.session;
  if (!s?.rule || !session) return;
  const anchor = leave(id);
  const name = ruleName(s.rule);
  setRuleOff(s.rule, true);
  const entry = record(declineEntry(session.historyField, { before: name, after: name, category: s.category }, { rule: s.rule }));
  session.remerge();
  if (anchor) showPill({ anchor, tone: 'dismissed', lead: `Turned off the “${name}” rule`, entry: entry.id });
}

export async function addToDictionary(id: string) {
  const s = find(id);
  if (!s) return;
  const word = s.original.trim();
  const anchor = store.card?.id === id ? anchorOf(id) : null;
  if (store.card?.id === id) store.card = null;
  store.settings = { ...store.settings, dictionary: withWord(store.settings.dictionary, word) };
  store.session?.remerge();
  await saved(sendAgain({ type: 'add-word', word }), anchor);
}

/** Fixes that can be applied without a decision: a clear replacement, correctness only. */
export const autoFixable = (list: Suggestion[], category: Category = 'correctness') =>
  list.filter((s) => s.category === category && isClearFix(s));

/** `text` with every fix in `run` applied, and each text on the way there, last fix first so offsets hold. */
function applied(text: string, run: Suggestion[]) {
  return [...run].reverse().reduce<string[]>((steps, s) => {
    const from = steps.at(-1) ?? text;
    return [...steps, from.slice(0, s.start) + s.replacements[0]! + from.slice(s.end)];
  }, []);
}

/**
 * Whether `run` (in text order) can go in as one edit, and so one undo step. A textarea or input takes any
 * run. A rich editor only takes one inside a single text node, where retyping what lies between can't lose
 * formatting, links or line breaks, and where no spacing is there for the browser to rewrite.
 */
function oneEdit(session: FieldSession, run: Suggestion[]): boolean {
  if (run.some((s, i) => i && s.start < run[i - 1]!.end)) return false;
  const { el, model, text } = session;
  const result = applied(text, run).at(-1)!;
  // An insertion over maxlength is cut short, which would lose the text at the end of the run.
  if (isTextControl(el)) return el.maxLength < 0 || result.length <= el.maxLength;
  // A site's own editor path is only trusted with one word at a time.
  if (!model || adapterFor()?.replace) return false;
  const from = run[0]!.start;
  const to = run.at(-1)!.end;
  const spacing = /^\s|\s$|\s\s|[^\S ]/;
  if (spacing.test(text.slice(from, to)) || spacing.test(result.slice(from, result.length - (text.length - to)))) return false;
  return model.nodes.some((node, i) => model.starts[i]! <= from && to <= model.starts[i]! + node.data.length);
}

/** Apply a run as a single edit, logged and counted fix by fix. False if it did not go in. */
function applyTogether(session: FieldSession, run: Suggestion[]): boolean | Promise<boolean> {
  const steps = applied(session.text, run);
  const result = steps.at(-1)!;
  const from = run[0]!.start;
  const to = run.at(-1)!.end;
  session.steps = steps;
  const edited = editField(session, from, to, result.slice(from, result.length - (session.text.length - to)));
  return after(edited, (ok) => {
    session.steps = null;
    if (ok) logTogether(session, run, result);
    return ok;
  });
}

function logTogether(session: FieldSession, run: Suggestion[], result: string) {
  if (sameText(session.text, result)) session.markSettled();
  let shift = 0;
  const placed = run.map((s) => {
    const at = s.start + shift;
    shift += s.replacements[0]!.length - (s.end - s.start);
    return { s, at };
  });
  for (const { s, at } of placed.reverse()) {
    const after = s.replacements[0]!;
    const without = result.slice(0, at) + s.original + result.slice(at + after.length);
    void send({ type: 'accepted', category: s.category });
    record(changeEntry('fix', session.historyField, without, result, { before: s.original, after, category: s.category }));
    session.forget({ start: at, end: at + s.original.length, original: s.original });
  }
  session.remerge();
}

export async function acceptAll(category: Category = 'correctness') {
  const session = store.session;
  if (!session || editPending(session.el)) return;
  session.sync();
  const runs: Suggestion[][] = [];
  for (const s of autoFixable(session.suggestions, category).sort((a, b) => a.start - b.start)) {
    const run = runs.at(-1);
    if (run && oneEdit(session, [...run, s])) run.push(s);
    else runs.push([s]);
  }
  /*
    An editor that redraws later is waited for. Carry on only if the field then reads as that edit left it:
    not after one it didn't show (it may still land, so nothing is tried again), nor once the person has typed
    or gone to another field.
  */
  const waited = async (edit: Promise<unknown>, want: string) => !!(await edit) && store.session === session && sameText(session.text, want);
  // The text between edits, so one undo can take them all back where the browser keeps a step for each.
  const texts = [session.text];
  const note = () => void (session.text !== texts.at(-1) && texts.push(session.text));
  // Last first, so earlier offsets stay valid while the text changes.
  fixing: for (const run of runs.reverse()) {
    note();
    if (run.length > 1) {
      const want = applied(session.text, run).at(-1)!;
      const together = applyTogether(session, run);
      if (together instanceof Promise) {
        if (await waited(together, want)) continue;
        break;
      }
      if (together) continue;
    }
    // One at a time: each is skipped if the text under it is no longer what was checked.
    for (const s of run.reverse()) {
      note();
      const want = applied(session.text, [s]).at(-1)!;
      const one = apply(s, s.replacements[0]!);
      if (one instanceof Promise && !(await waited(one, want))) break fixing;
    }
  }
  note();
  undoAsOne(session.el, () => readField(session.el).text, texts);
  store.panel.expanded = null;
  store.card = null;
  store.update();
}

export const canLearn = (s: Suggestion) =>
  s.category === 'correctness' && /^[\p{L}'’-]+$/u.test(s.original.trim()) && s.original.trim().length > 1;

/**
 * Undo an applied change, or bring back a declined suggestion. A change is only
 * undone while the text where it landed is still exactly what it inserted.
 * Returns false, changing nothing, when it can't.
 */
export function undo(entryId: number): boolean | Promise<boolean> {
  const e = store.history.find((x) => x.id === entryId);
  if (!e || e.undone) return false;
  if (e.kind === 'dismiss' || e.kind === 'hide') {
    e.undone = true;
    if (e.dismissKey) store.dismissed.delete(e.dismissKey);
    for (const k of e.moreKeys ?? []) store.dismissed.delete(k);
    if (e.hidden) store.hiddenKinds.delete(e.hidden);
    if (e.rule) setRuleOff(e.rule, false);
    if (e.marks) {
      void saved(send({ type: 'forget', marks: e.marks }));
      store.session?.restore(e.marks.map((m) => m.key));
    }
    // Every field on the page shares these; the active one shows the change now, others when they resume.
    store.session?.remerge();
    store.update();
    return true;
  }
  const session = e.field.resolve();
  if (!session || editPending(session.el)) return false;
  session.sync();
  const plan = undoPlan(e, session.text);
  if (!plan.ok) {
    store.update();
    return false;
  }
  // Marked first, so the edit's own input event isn't taken for a later edit over this span.
  e.undone = true;
  return after(editField(session, plan.start, plan.end, plan.text), (ok) => {
    if (!ok) e.undone = false;
    store.update();
    return ok;
  });
}

/** Undo from the pill, which then says if it couldn't. */
export function undoFromPill() {
  const p = store.pill;
  if (!p?.entry) return closePill();
  void after(undo(p.entry), (ok) => (ok ? closePill() : showPill({ anchor: p.anchor, tone: 'info', lead: "Can't undo because the text has changed" })));
}

// ---- Cards ------------------------------------------------------------------------

/** Suggestions in reading order that show in the field now, for moving card to card. */
const shown = () => (store.session?.suggestions ?? []).filter((s) => store.rects.has(s.id));

/**
 * Open the card for the next (1) or previous (-1) suggestion, scrolling its word
 * into view. Wraps around. Returns false when there is nowhere to go.
 */
export function stepCard(dir: 1 | -1): boolean {
  const all = store.session?.suggestions ?? [];
  if (!all.length) return false;
  const i = store.card ? all.findIndex((s) => s.id === store.card!.id) : -1;
  const next = all[(i + dir + all.length) % all.length];
  if (!next || next.id === store.card?.id) return false;
  reveal(next.id);
  store.card = { id: next.id, focus: true };
  store.highlight = next.id;
  store.update();
  return true;
}

/** Open the first suggestion's card with keyboard focus in it. */
export function focusFirstCard() {
  const first = shown()[0] ?? store.session?.suggestions[0];
  if (!first) return false;
  reveal(first.id);
  openCard(first.id, { focus: true });
  return true;
}

export function openCard(id: string, how: { clicked?: boolean; focus?: boolean } = {}) {
  clearTimeout(pillTimer);
  store.pill = null;
  store.card = { id, ...how };
  store.highlight = id;
  store.toolbar = null;
  store.update();
}

export function closeCard() {
  if (!store.card) return;
  store.card = null;
  store.highlight = null;
  store.update();
}

/** Show one suggestion in the assistant's review list. */
export function openInAssistant(id: string) {
  store.panel.filter = 'all';
  store.panel.expanded = id;
  openPanel('review');
  store.highlight = id;
}

// ---- Panel ------------------------------------------------------------------------

export function visibleInPanel(): Suggestion[] {
  const list = store.session?.suggestions ?? [];
  const f = store.panel.filter;
  return list.filter((s) => matchesFilter(s, f));
}

export function openPanel(tab: Tab = store.panel.tab, filter?: ReviewFilter) {
  store.panel.open = true;
  store.panel.tab = tab;
  if (filter) {
    store.panel.filter = filter;
    store.panel.expanded = null;
  }
  store.card = null;
  store.update();
}

export function closePanel() {
  store.panel.open = false;
  store.highlight = null;
  store.update();
  store.session?.el.focus({ preventScroll: true });
}

/** Open one row in the review list; '' collapses them all. */
export function expand(id: string) {
  store.panel.expanded = id;
  store.highlight = id || null;
  reveal(id);
  store.update();
}

/** Scroll a suggestion's word into view in the field. */
export function reveal(id: string) {
  const s = id ? find(id) : undefined;
  const session = store.session;
  if (s && session) revealRange(session.el, session.model, s.start, s.end);
}

export const openSettings = () => void send({ type: 'open-settings' });

/** Pick the style for this page (null for none); `forSite` also makes it this site's default. */
export function setPageStyle(id: string | null, forSite = false) {
  store.pageStyle = id;
  if (forSite) {
    const host = location.hostname;
    const { [host]: _old, ...rest } = store.settings.siteStyles;
    // Optimistic: the worker writes it and the settings come back the same.
    store.settings = { ...store.settings, siteStyles: id ? { ...rest, [host]: id } : rest };
    void saved(sendAgain({ type: 'site-style', host, styleId: id }));
  }
  store.update();
}

/** Quick settings changed from the page, shown at once and saved through the worker. */
export function quickSet(patch: QuickSet) {
  const { categories, ...rest } = patch;
  store.settings = { ...store.settings, ...rest, ...(categories ? { categories: { ...store.settings.categories, ...categories } } : {}) };
  // The worker checks with what is stored, so the field is checked again once the save is in.
  // The stored copy then matches this one, so the settings change alone wouldn't recheck it.
  const recheck = !!(patch.goals || patch.dialect || categories);
  void saved(sendAgain({ type: 'quick-set', patch })).then(() => recheck && store.session?.recheck());
  store.update();
}
export const turnOnAi = () => void saved(sendAgain({ type: 'turn-on-ai' }));

// ---- Selection rewrites -------------------------------------------------------------

export const MODE_LABEL: Record<RewriteMode, string> = {
  improve: 'Improving',
  shorten: 'Shortening',
  expand: 'Expanding',
  simplify: 'Simplifying',
  formal: 'Making it formal',
  friendly: 'Making it friendlier',
  confident: 'Making it confident',
  fix: 'Fixing mistakes',
  custom: 'Rewriting',
  restyle: 'Rewriting in your style',
};

/**
 * Show a loading state for the toolbar's selection, then the answer. The answer is
 * dropped if the user has moved on: another request, another selection or another field.
 */
async function toolbarRequest<T>(label: string, req: (session: FieldSession) => Promise<Result<T>>, done: (data: T) => ToolbarStep) {
  const t = store.toolbar;
  const session = store.session;
  if (!t || !session) return;
  const base = { start: t.start, end: t.end, original: t.original, source: t.source };
  const loading: Toolbar = { ...base, phase: 'loading', label };
  store.toolbar = loading;
  store.update();
  const res = await req(session);
  if (store.toolbar !== loading || store.session !== session) return;
  const retry = () => {
    store.toolbar = t;
    void toolbarRequest(label, req, done);
  };
  store.toolbar = res.ok ? { ...base, ...done(res.data) } : { ...base, phase: 'error', message: res.error, retry };
  store.update();
}

type ToolbarStep = { phase: 'result'; result: string; mode: RewriteMode; instruction?: string } | { phase: 'synonyms'; words: string[] };

export function rewriteSelection(mode: RewriteMode, instruction?: string) {
  const original = store.toolbar?.original ?? '';
  return toolbarRequest(
    MODE_LABEL[mode],
    (session) =>
      send({ type: 'rewrite', text: original, mode, instruction, context: session.text, goals: store.goals(), styleId: store.styleId() }),
    (result) => ({ phase: 'result', result, mode, instruction }),
  );
}

export function synonymsForSelection() {
  const t = store.toolbar;
  if (!t) return;
  return toolbarRequest(
    'Finding synonyms',
    () => send({ type: 'synonyms', word: t.original.trim(), sentence: sentenceAround(t.source, t.start, t.end) }),
    (words) => ({ phase: 'synonyms', words }),
  );
}

/** Put text in place of the toolbar's selection, keeping the selection's own outer spaces. */
export function replaceSelection(text: string) {
  const t = store.toolbar;
  const session = store.session;
  if (!t || !session || editPending(session.el)) return;
  session.sync();
  // Carry the selection across any edit made since it was taken; give up if the edit touched it.
  const [range] = rebase([{ start: t.start, end: t.end }], t.source, session.text);
  if (!range || session.text.slice(range.start, range.end) !== t.original) {
    const retry = () => {
      store.toolbar = null;
      store.update();
    };
    store.toolbar = { ...t, phase: 'error', message: 'The text changed. Select it again to rewrite it.', retry };
    store.update();
    return;
  }
  const lead = t.original.match(/^\s*/)![0];
  const trail = t.original.match(/\s*$/)![0];
  const kind = t.phase === 'synonyms' ? 'synonym' : 'rewrite';
  const changed = change(session, kind, range.start, range.end, lead + text.trim() + trail, { before: t.original.trim(), after: text.trim() });
  void after(changed, (entry) => {
    if (store.session !== session) return;
    store.toolbar = entry
      ? null
      : { ...t, phase: 'error', message: "This editor couldn't apply the change.", retry: () => { store.toolbar = null; store.update(); } };
    store.update();
  });
}
