import type { Mark } from '../core/dismissals';
import type { Category } from '../core/types';
import { changedRange, rebase } from './text';

/*
  Edit history for the current page: every change grammarfree made and every
  suggestion the user declined. In memory only; the list is gone on reload,
  though the worker keeps dismissals (core/dismissals.ts) and turned-off rules. Applied changes remember the exact span they left in the text
  and follow it through later edits, so Undo only ever puts back what it took out.
*/

export type HistoryKind = 'fix' | 'rewrite' | 'synonym' | 'dismiss' | 'hide';

/** The span a change left in the field's text, as of `text`. */
export type Span = { start: number; end: number; removed: string; inserted: string };

export interface HistoryEntry<F = unknown> {
  id: number;
  kind: HistoryKind;
  /** Date.now() when it happened. */
  at: number;
  /** The field it happened in. */
  field: F;
  category?: Category;
  /** What the user saw change, for display. */
  before: string;
  after: string;
  /** Applied changes only: where the change sits now, or null once a later edit touched it. */
  span?: Span | null;
  /** The field text `span` refers to. */
  text?: string;
  /** Dismissals: the key to remove to bring the suggestion back. */
  dismissKey?: string;
  /** Dismissing every suggestion like one: the other keys to remove as well. */
  moreKeys?: string[];
  /** Hidden kinds: the kind to show again. */
  hidden?: Category;
  /** Dismissals: what the worker was asked to remember. */
  marks?: Mark[];
  /** Turned-off rules: the rule to turn back on. */
  rule?: string;
  /** Undone or restored. */
  undone?: boolean;
}

/** History keeps a field's identity while its editor and session are alive. */
export class HistoryField<T extends { id: number; el: { isConnected: boolean } }> {
  readonly id: number;
  private readonly ref: WeakRef<T>;
  constructor(field: T) {
    this.id = field.id;
    this.ref = new WeakRef(field);
  }
  resolve() {
    const field = this.ref.deref();
    return field?.el.isConnected ? field : undefined;
  }
}

export const HISTORY_CAP = 50;

let nextId = 0;

/** An entry for a change from `oldText` to `newText`, or null when nothing changed. */
export function changeEntry<F>(
  kind: Extract<HistoryKind, 'fix' | 'rewrite' | 'synonym'>,
  field: F,
  oldText: string,
  newText: string,
  shown: { before: string; after: string; category?: Category },
  now = Date.now(),
): HistoryEntry<F> | null {
  if (oldText === newText) return null;
  const { start, oldEnd, newEnd } = changedRange(oldText, newText);
  return {
    id: ++nextId,
    kind,
    at: now,
    field,
    category: shown.category,
    before: shown.before,
    after: shown.after,
    span: { start, end: newEnd, removed: oldText.slice(start, oldEnd), inserted: newText.slice(start, newEnd) },
    text: newText,
  };
}

export function declineEntry<F>(
  field: F,
  shown: { before: string; after: string; category: Category },
  extra: { dismissKey: string; moreKeys?: string[]; marks?: Mark[] } | { hidden: Category } | { rule: string },
  now = Date.now(),
): HistoryEntry<F> {
  return { id: ++nextId, kind: 'dismissKey' in extra ? 'dismiss' : 'hide', at: now, field, ...shown, ...extra };
}

/** Newest first, at most `cap` entries. */
export function pushEntry<F>(list: HistoryEntry<F>[], entry: HistoryEntry<F>, cap = HISTORY_CAP): HistoryEntry<F>[] {
  return [entry, ...list].slice(0, cap);
}

/** Carry spans of `field`'s live entries across an edit; a span the edit touched is lost (null). */
export function rebaseEntries<F>(list: HistoryEntry<F>[], field: F, oldText: string, newText: string): void {
  if (oldText === newText) return;
  const live = list.filter((e) => e.field === field && e.span && !e.undone);
  // Usually every entry was last seen at oldText, and one diff serves them all.
  const batch = live.filter((e) => e.text === oldText);
  const kept = new Map(rebase(batch.map((e, i) => ({ start: e.span!.start, end: e.span!.end, i })), oldText, newText).map((r) => [r.i, r]));
  batch.forEach((e, i) => {
    const r = kept.get(i);
    e.span = r ? { ...e.span!, start: r.start, end: r.end } : null;
    e.text = newText;
  });
  for (const e of live) if (e.text !== newText) relocate(e, newText);
}

function relocate(e: HistoryEntry<unknown>, text: string) {
  if (!e.span || e.text === undefined) return;
  const [r] = rebase([{ start: e.span.start, end: e.span.end }], e.text, text);
  e.span = r ? { ...e.span, start: r.start, end: r.end } : null;
  e.text = text;
}

export type UndoPlan = { ok: true; start: number; end: number; text: string } | { ok: false; reason: 'changed' | 'done' | 'none' };

/**
 * How to undo an applied change against the field's current text: replace
 * [start, end) with what was there before. Refused when a later edit touched
 * the span or the text there is no longer what the change inserted.
 */
export function undoPlan(e: HistoryEntry<unknown>, current: string): UndoPlan {
  if (e.undone) return { ok: false, reason: 'done' };
  if (e.span === undefined) return { ok: false, reason: 'none' };
  if (e.text !== undefined && e.text !== current) relocate(e, current);
  const s = e.span;
  if (!s || current.slice(s.start, s.end) !== s.inserted) return { ok: false, reason: 'changed' };
  return { ok: true, start: s.start, end: s.end, text: s.removed };
}

/** Whether Undo or Restore still applies. Cheap; for showing the button. */
export const canUndo = (e: HistoryEntry<unknown>) => !e.undone && (e.span === undefined ? true : e.span !== null && (!(e.field instanceof HistoryField) || !!e.field.resolve()));

/** "Just now", "4 min ago", "2 h ago". */
export function relativeTime(then: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 45) return 'Just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'Yesterday' : `${d} days ago`;
}
