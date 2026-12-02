import { describe, expect, it } from 'vitest';
import {
  canUndo, changeEntry, declineEntry, pushEntry, rebaseEntries, relativeTime, undoPlan, type HistoryEntry,
} from '../src/content/history';

const F = { name: 'field' };
const G = { name: 'other field' };

/** Apply an undo plan to text, as the field would. */
const applyPlan = (text: string, plan: ReturnType<typeof undoPlan>) =>
  plan.ok ? text.slice(0, plan.start) + plan.text + text.slice(plan.end) : text;

describe('recording changes', () => {
  it('keeps the minimal span a fix left', () => {
    const e = changeEntry('fix', F, 'I recieve mail', 'I receive mail', { before: 'recieve', after: 'receive', category: 'correctness' }, 0)!;
    expect(e.kind).toBe('fix');
    expect(e.category).toBe('correctness');
    const s = e.span!;
    expect('I receive mail'.slice(s.start, s.end)).toBe(s.inserted);
    expect('I recieve mail'.slice(s.start, s.start + s.removed.length)).toBe(s.removed);
  });

  it('records nothing when the text did not change', () => {
    expect(changeEntry('rewrite', F, 'same', 'same', { before: 'same', after: 'same' })).toBeNull();
  });

  it('records dismissals and hidden kinds without a span', () => {
    const d = declineEntry(F, { before: 'utilize', after: 'use', category: 'clarity' }, { dismissKey: 'k' });
    expect(d.kind).toBe('dismiss');
    expect(d.span).toBeUndefined();
    const h = declineEntry(F, { before: '', after: '', category: 'delivery' }, { hidden: 'delivery' });
    expect(h.kind).toBe('hide');
    expect(canUndo(d)).toBe(true);
  });

  it('keeps the newest entries first, up to the cap', () => {
    let list: HistoryEntry<typeof F>[] = [];
    for (let i = 0; i < 60; i++) list = pushEntry(list, declineEntry(F, { before: `${i}`, after: '', category: 'clarity' }, { dismissKey: `${i}` }), 50);
    expect(list).toHaveLength(50);
    expect(list[0]!.before).toBe('59');
    expect(list[49]!.before).toBe('10');
  });
});

describe('undo', () => {
  it('puts back exactly what the change replaced', () => {
    const old = 'Their going home now.';
    const now = "They're going home now.";
    const e = changeEntry('fix', F, old, now, { before: 'Their', after: "They're" })!;
    const plan = undoPlan(e, now);
    expect(plan.ok).toBe(true);
    expect(applyPlan(now, plan)).toBe(old);
  });

  it('still works after edits elsewhere, before and after the change', () => {
    const old = 'The cat sat on teh mat.';
    let text = 'The cat sat on the mat.';
    const list = [changeEntry('fix', F, old, text, { before: 'teh', after: 'the' })!];
    let next = 'Today the cat sat on the mat.';
    rebaseEntries(list, F, 'The cat sat on the mat.', next);
    text = next;
    next = text + ' It was happy.';
    rebaseEntries(list, F, text, next);
    text = next;
    const plan = undoPlan(list[0]!, text);
    expect(plan.ok).toBe(true);
    expect(applyPlan(text, plan)).toBe('Today the cat sat on teh mat. It was happy.');
  });

  it('refuses once a later edit touched the changed words', () => {
    const old = 'a quick test';
    const text = 'a fast test';
    const list = [changeEntry('synonym', F, old, text, { before: 'quick', after: 'fast' })!];
    rebaseEntries(list, F, text, 'a faster test');
    expect(list[0]!.span).toBeNull();
    expect(canUndo(list[0]!)).toBe(false);
    expect(undoPlan(list[0]!, 'a faster test')).toEqual({ ok: false, reason: 'changed' });
  });

  it('refuses when the text was changed behind its back', () => {
    const e = changeEntry('fix', F, 'colour', 'color', { before: 'colour', after: 'color' })!;
    // No rebase was seen; the field now says something unrelated.
    expect(undoPlan(e, 'something else entirely').ok).toBe(false);
  });

  it('only rebases entries for the field that changed', () => {
    const e = changeEntry('fix', G, 'teh end', 'the end', { before: 'teh', after: 'the' })!;
    const span = { ...e.span! };
    rebaseEntries([e], F, 'x', 'xy');
    expect(e.span).toEqual(span);
  });

  it('does not undo twice', () => {
    const e = changeEntry('fix', F, 'teh', 'the', { before: 'teh', after: 'the' })!;
    e.undone = true;
    expect(undoPlan(e, 'the')).toEqual({ ok: false, reason: 'done' });
    expect(canUndo(e)).toBe(false);
  });
});

describe('relative time', () => {
  const now = 1_000_000_000;
  it('reads like a person would say it', () => {
    expect(relativeTime(now - 5_000, now)).toBe('Just now');
    expect(relativeTime(now - 4 * 60_000, now)).toBe('4 min ago');
    expect(relativeTime(now - 2 * 3_600_000, now)).toBe('2 h ago');
    expect(relativeTime(now - 26 * 3_600_000, now)).toBe('Yesterday');
    expect(relativeTime(now - 3 * 86_400_000, now)).toBe('3 days ago');
    expect(relativeTime(now + 10_000, now)).toBe('Just now');
  });
});

it('keeps a weak field identity in history and expires Undo on detach', async () => {
  const { HistoryField } = await import('../src/content/history');
  const session = { id: 8, el: { isConnected: true } };
  const field = new HistoryField(session);
  const entry = changeEntry('fix', field, 'bad', 'good', { before: 'bad', after: 'good' })!;
  expect(entry.field).not.toBe(session);
  expect(field.id).toBe(session.id);
  expect(canUndo(entry)).toBe(true);
  session.el.isConnected = false;
  expect(field.resolve()).toBeUndefined();
  expect(canUndo(entry)).toBe(false);
});
