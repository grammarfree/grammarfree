import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DISMISSALS_MAX, forget, recall, remember } from '../src/core/dismissals';
import { mergeSuggestions } from '../src/content/text';
import { loadSettings, updateSettings } from '../src/core/storage';
import type { Suggestion } from '../src/core/types';

let stored: Record<string, unknown> = {};
vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: async (key: string) => ({ [key]: structuredClone(stored[key]) }),
      set: async (items: Record<string, unknown>) => { Object.assign(stored, structuredClone(items)); },
    },
  },
});

const mark = { key: 'correctness\u0000teh\u0000the', sentence: 'Send teh report to Priya.' };
const prints = () => (stored.dismissals as { prints: string[] }).prints;

describe('remembered dismissals', () => {
  beforeEach(() => { stored = {}; });

  it('keeps a dismissal for the same text on the same site only', async () => {
    await remember('mail.example', [mark]);
    expect(await recall('mail.example', [mark])).toEqual([true]);
    expect(await recall('other.example', [mark])).toEqual([false]);
    expect(await recall('mail.example', [{ ...mark, sentence: 'Where is teh invoice?' }])).toEqual([false]);
    // A full stop or a re-wrapped line is still the same text.
    expect(await recall('mail.example', [{ ...mark, sentence: 'Send teh\nreport to Priya' }])).toEqual([true]);
  });

  it('writes nothing that can be read back, under a salt of its own', async () => {
    await remember('mail.example', [mark]);
    const written = JSON.stringify(stored);
    for (const word of ['teh', 'report', 'Priya', 'mail.example', 'correctness']) expect(written).not.toContain(word);
    const first = prints();
    stored = {};
    await remember('mail.example', [mark]);
    expect(prints()).not.toEqual(first);
  });

  it('records nothing without a site', async () => {
    await remember('', [mark]);
    expect(stored).toEqual({});
  });

  it('forgets on undo', async () => {
    const other = { ...mark, key: 'correctness\u0000recieve\u0000receive' };
    await remember('mail.example', [mark, other]);
    await forget('mail.example', [mark]);
    expect(await recall('mail.example', [mark, other])).toEqual([false, true]);
  });

  it('keeps the newest and drops the oldest', async () => {
    const nth = (n: number) => ({ ...mark, sentence: `Sentence ${n}` });
    await remember('a.example', Array.from({ length: DISMISSALS_MAX }, (_, i) => nth(i)));
    // Dismissed again, so it is the newest now.
    await remember('a.example', [nth(0)]);
    await remember('a.example', [nth(DISMISSALS_MAX)]);
    expect(prints()).toHaveLength(DISMISSALS_MAX);
    expect(await recall('a.example', [nth(0), nth(1), nth(2), nth(DISMISSALS_MAX)])).toEqual([true, false, true, true]);
  });
});

describe('a rule turned off', () => {
  beforeEach(() => { stored = {}; });

  const flag = (rule: string, category: Suggestion['category'], start: number): Suggestion => ({
    id: rule, start, end: start + 3, original: 'teh', replacements: ['the'], title: 't', explanation: '', category, source: 'local', rule,
  });

  it('hides that rule only, and shows it again once turned on', async () => {
    const found = [flag('The', 'correctness', 0), flag('LongSentences', 'clarity', 10)];
    const shown = async () => mergeSuggestions(found, [], new Set(), [], (await loadSettings()).rulesOff).map((s) => s.rule);
    await updateSettings({ rulesOff: ['The'] });
    expect(await shown()).toEqual(['LongSentences']);
    await updateSettings({ rulesOff: [] });
    expect(await shown()).toEqual(['The', 'LongSentences']);
  });

  it('does not hide another rule\'s flag on the same words', () => {
    const both = [flag('The', 'correctness', 0), flag('SpellCheck', 'correctness', 0)];
    expect(mergeSuggestions(both, [], new Set(), [], ['The']).map((s) => s.rule)).toEqual(['SpellCheck']);
  });
});
