import { describe, expect, it } from 'vitest';
import type { Suggestion } from '../src/core/types';
import { changedRange, dismissKey, mergeSuggestions, rebase, runsIn, sentenceAround, successorAfterEdit, type TextModel, trimSpan } from '../src/content/text';

const sug = (text: string, original: string, rep: string, extra: Partial<Suggestion> = {}): Suggestion => {
  const start = text.indexOf(original);
  return {
    id: '', start, end: start + original.length, original, replacements: [rep],
    title: 't', explanation: '', category: 'correctness', source: 'local', ...extra,
  };
};

describe('changedRange', () => {
  it('finds the one span that differs', () => {
    expect(changedRange('the cat sat', 'the dog sat')).toEqual({ start: 4, oldEnd: 7, newEnd: 7 });
    expect(changedRange('abc', 'abXc')).toEqual({ start: 2, oldEnd: 2, newEnd: 3 });
  });
});

describe('rebase', () => {
  const before = 'Teh cat sat on teh mat.';
  const list = [sug(before, 'Teh', 'The'), sug(before, 'teh mat', 'the mat')];

  it('shifts marks after an edit and keeps those before it', () => {
    const after = 'Teh big cat sat on teh mat.';
    const out = rebase(list, before, after);
    expect(out.map((s) => after.slice(s.start, s.end))).toEqual(['Teh', 'teh mat']);
  });

  it('drops a mark the edit touched, including typing onto the end of its word', () => {
    expect(rebase(list, before, 'Tehx cat sat on teh mat.').map((s) => s.original)).toEqual(['teh mat']);
    expect(rebase(list, before, 'Teh cat sat on teh mats.').map((s) => s.original)).toEqual(['Teh']);
  });

  it('follows the same occurrence of a repeated word, not the first one', () => {
    const [range] = rebase([{ start: 9, end: 12 }], 'cat then cat', 'X cat then cat');
    expect(range).toEqual({ start: 11, end: 14 });
  });

  it('drops a mark when the edit could have been on either side of it', () => {
    // "cat then " was added before the text, but the diff can't tell that from an append.
    expect(rebase([{ start: 9, end: 12 }], 'cat then cat', 'cat then cat then cat')).toEqual([]);
    expect(rebase([{ start: 0, end: 3 }], 'cat then cat', 'cat then cat then cat')).toEqual([]);
  });

  it('keeps a mark when a space is typed right after it', () => {
    const out = rebase(list, before, 'Teh  cat sat on teh mat.');
    expect(out.map((s) => s.original)).toEqual(['Teh', 'teh mat']);
  });
});

describe('mergeSuggestions', () => {
  const text = 'Their going to the libary.';
  const local = [sug(text, 'libary', 'library'), sug(text, 'Their', 'There')];
  const ai = [sug(text, 'Their going', "They're going", { source: 'ai', category: 'correctness' })];

  it('prefers the AI where the two overlap and sorts by position', () => {
    const out = mergeSuggestions(local, ai, new Set());
    expect(out.map((s) => [s.source, s.original])).toEqual([['ai', 'Their going'], ['local', 'libary']]);
  });

  it('gives the same suggestion the same id across merges', () => {
    const a = mergeSuggestions(local, ai, new Set());
    const b = mergeSuggestions(local, ai, new Set());
    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id));
    expect(new Set(a.map((s) => s.id)).size).toBe(a.length);
  });

  it('hides dismissed suggestions and words in the dictionary', () => {
    expect(mergeSuggestions(local, [], new Set([dismissKey(local[0]!)])).map((s) => s.original)).toEqual(['Their']);
    expect(mergeSuggestions(local, [], new Set(), ['Libary']).map((s) => s.original)).toEqual(['Their']);
  });
});

describe('sentenceAround', () => {
  it('returns the sentence holding the span', () => {
    const t = 'First one. The quick fox jumps! Last';
    expect(sentenceAround(t, t.indexOf('quick'), t.indexOf('quick') + 5)).toBe('The quick fox jumps!');
  });
});

describe('trimSpan', () => {
  it('leaves the spaces at a span’s ends out, so its underline stops at the words', () => {
    const t = 'a  big  dog';
    expect(trimSpan(t, 1, 8)).toEqual({ start: 3, end: 6 });
    expect(trimSpan(t, 3, 6)).toEqual({ start: 3, end: 6 });
    expect(trimSpan('one\ntwo', 3, 7)).toEqual({ start: 4, end: 7 });
  });

  it('keeps a span that is nothing but spaces, such as a doubled space', () => {
    expect(trimSpan('a  b', 1, 3)).toEqual({ start: 1, end: 3 });
  });
});

describe('runsIn', () => {
  // "Bring your **libary** card.\nNext" as text nodes; the newline belongs to no node.
  const node = (data: string) => ({ data }) as Text;
  const nodes = [node('Bring your '), node('lib'), node(''), node('ary'), node(' card.'), node('Next')];
  const m: TextModel = { text: 'Bring your libary card.\nNext', nodes, starts: [0, 11, 14, 14, 17, 24] };
  const parts = (start: number, end: number) => runsIn(m, start, end).map((r) => r.node.data.slice(r.start, r.end));

  it('splits a span at each formatting change and skips empty nodes', () => {
    expect(parts(11, 17)).toEqual(['lib', 'ary']);
    expect(parts(6, 22)).toEqual(['your ', 'lib', 'ary', ' card']);
  });

  it('keeps a span inside one node whole, and skips the newline between blocks', () => {
    expect(parts(12, 13)).toEqual(['i']);
    expect(parts(18, 28)).toEqual(['card.', 'Next']);
    expect(parts(23, 24)).toEqual([]);
  });
});

describe('successorAfterEdit', () => {
  it('finds the successor by position when identical rows are renumbered', () => {
    const before = 'teh a teh b teh c';
    const rows = mergeSuggestions([sug(before, 'teh', 'the'), { ...sug(before, 'teh', 'the'), start: 6, end: 9 }, { ...sug(before, 'teh', 'the'), start: 12, end: 15 }], [], new Set());
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    const [first, second, third] = rows as [Suggestion, Suggestion, Suggestion];
    // Accept the first: "teh" -> "the", then rebuild with only the remaining two.
    const after = 'the a teh b teh c';
    const rebuilt = mergeSuggestions(
      [{ ...second, start: second.start, end: second.end }, { ...third, start: third.start, end: third.end }],
      [],
      new Set(),
    );
    // The stale id of the old second row now names the old third row.
    expect(rebuilt.find((r) => r.id === second.id)?.start).toBe(third.start);
    const found = successorAfterEdit(rebuilt, second, { start: first.start, end: first.end, delta: after.length - before.length });
    expect(found?.start).toBe(second.start);
  });

  it('shifts the successor by the length change and falls back to the next row, then the last', () => {
    const rows = [{ start: 0, original: 'a' }, { start: 10, original: 'b' }];
    expect(successorAfterEdit(rows, { start: 8, original: 'b' }, { start: 2, end: 4, delta: 2 })?.original).toBe('b');
    expect(successorAfterEdit(rows, { start: 3, original: 'gone' }, { start: 2, end: 4, delta: 0 })?.original).toBe('b');
    expect(successorAfterEdit(rows, { start: 30, original: 'gone' }, { start: 20, end: 24, delta: 0 })?.original).toBe('b');
    expect(successorAfterEdit(rows, null, { start: 0, end: 1, delta: 0 })).toBeNull();
    expect(successorAfterEdit([], { start: 5, original: 'x' }, { start: 0, end: 1, delta: 0 })).toBeNull();
  });
});
