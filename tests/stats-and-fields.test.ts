import { describe, expect, it } from 'vitest';
import { checkable, forceCheckable, isNonProseInput } from '../src/content/geometry';
import {
  emptyStatsStore,
  ignoreLearnedWord,
  lastNDays,
  recordEvent,
  suggestedDictionaryWords,
  summarizeHistory,
  tuningSuggestions,
} from '../src/core/stats';
import { DEFAULT_SETTINGS, migrateSettings } from '../src/core/storage';

type MockNode = {
  tagName?: string;
  attrs: Record<string, string>;
  parentElement: MockNode | null;
  getAttribute(name: string): string | null;
};

function mockEl(tagName: string, attrs: Record<string, string> = {}, parentElement: MockNode | null = null): MockNode {
  return {
    tagName,
    attrs,
    parentElement,
    getAttribute(name: string) {
      return name in this.attrs ? this.attrs[name]! : null;
    },
  };
}

describe('non-prose field filtering and on-demand force check', () => {
  it('skips search, find, filter, username, and command-palette inputs', () => {
    expect(isNonProseInput(mockEl('INPUT', { placeholder: 'Search repositories...' }))).toBe(true);
    expect(isNonProseInput(mockEl('INPUT', { name: 'q' }))).toBe(true);
    expect(isNonProseInput(mockEl('INPUT', { id: 'find-file' }))).toBe(true);
    expect(isNonProseInput(mockEl('INPUT', { 'aria-label': 'Filter issues' }))).toBe(true);
    expect(isNonProseInput(mockEl('INPUT', { name: 'username' }))).toBe(true);
    expect(isNonProseInput(mockEl('INPUT', { 'aria-autocomplete': 'list' }))).toBe(true);
    expect(isNonProseInput(mockEl('INPUT', { inputmode: 'numeric' }))).toBe(true);

    const searchLandmark = mockEl('FORM', { role: 'search' });
    expect(isNonProseInput(mockEl('INPUT', { placeholder: 'Jump to...' }, searchLandmark))).toBe(true);
  });

  it('keeps genuine prose inputs checkable', () => {
    expect(checkable(mockEl('INPUT', { id: 'mail-subject', placeholder: 'Subject' }))).toBe(true);
    expect(checkable(mockEl('INPUT', { id: 'support-help', 'aria-label': 'How can we help?' }))).toBe(true);
    expect(checkable(mockEl('TEXTAREA', { name: 'comment' }))).toBe(true);
  });

  it('allows right-click forceCheckable to override filters on any field', () => {
    const searchInput = mockEl('INPUT', { name: 'search', placeholder: 'Search...' });
    expect(checkable(searchInput)).toBe(false);
    forceCheckable(searchInput as unknown as HTMLElement);
    expect(checkable(searchInput)).toBe(true);
  });
});

describe('stats history and local learning', () => {
  it('tracks checks, fixes, dismissals, streaks, and dictionary candidates locally', () => {
    let store = emptyStatsStore();
    store = recordEvent(store, { kind: 'check', day: '2026-11-30' });
    store = recordEvent(store, { kind: 'accepted', category: 'correctness', day: '2026-11-30' });
    store = recordEvent(store, { kind: 'check', day: '2026-12-01' });
    store = recordEvent(store, { kind: 'dismissed', category: 'correctness', word: 'grammarfree', day: '2026-12-01' });
    store = recordEvent(store, { kind: 'dismissed', category: 'correctness', word: 'Grammarfree', day: '2026-12-01' });

    const now = new Date('2026-12-01T15:00:00');
    const week = lastNDays(store.history, 7, now);
    expect(week).toHaveLength(7);
    expect(week[6]?.checks).toBe(1);

    const sum = summarizeHistory(store.history, now);
    expect(sum.checks).toBe(2);
    expect(sum.accepted).toBe(1);
    expect(sum.dismissed).toBe(2);
    expect(sum.streak).toBe(2);
    expect(sum.acceptRate).toBe(33);

    expect(suggestedDictionaryWords(store, [])).toEqual([{ word: 'grammarfree', count: 2 }]);
    expect(suggestedDictionaryWords(store, ['Grammarfree'])).toEqual([]);

    const ignored = ignoreLearnedWord(store, 'grammarfree');
    expect(suggestedDictionaryWords(ignored, [])).toEqual([]);
  });

  it('keeps a newly dismissed word when the list is full, dropping the least-dismissed older one', () => {
    const dismissedWords: Record<string, number> = {};
    for (let i = 0; i < 120; i++) {
      const word = `word${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`;
      dismissedWords[word] = word === 'wordbb' ? 2 : 3;
    }
    let store = { history: [], learning: { dismissedWords, ignoredWords: [] } } as ReturnType<typeof emptyStatsStore>;
    for (let i = 0; i < 4; i++) store = recordEvent(store, { kind: 'dismissed', category: 'correctness', word: 'Harperish' });

    const kept = store.learning.dismissedWords;
    expect(Object.keys(kept)).toHaveLength(120);
    expect(kept.Harperish).toBe(4);
    expect(kept.wordbb).toBeUndefined();
    expect(kept.wordaa).toBe(3);
    expect(suggestedDictionaryWords(store, [])[0]).toEqual({ word: 'Harperish', count: 4 });
  });

  it('suggests turning off noisy optional categories with >= 70% dismissals', () => {
    let store = emptyStatsStore();
    for (let i = 0; i < 4; i++) {
      store = recordEvent(store, { kind: 'dismissed', category: 'delivery', day: '2026-12-01' });
    }
    store = recordEvent(store, { kind: 'accepted', category: 'delivery', day: '2026-12-01' });

    const ideas = tuningSuggestions(store.history, DEFAULT_SETTINGS);
    expect(ideas).toEqual([{ category: 'delivery', dismissRate: 80, total: 5 }]);
  });

  it('migrates cardDetail cleanly with compact as default', () => {
    expect(migrateSettings({}).cardDetail).toBe('compact');
    expect(migrateSettings({ cardDetail: 'minimal' }).cardDetail).toBe('minimal');
    expect(migrateSettings({ cardDetail: 'detailed' }).cardDetail).toBe('detailed');
    expect(migrateSettings({ cardDetail: 'bogus' }).cardDetail).toBe('compact');
  });
});
