import { describe, expect, it, vi } from 'vitest';
import { aiFailed, isRateLimited, kindCounts, kindPhrase, leadKind, matchesFilter, moodFor, summarize, totalOf } from '../src/content/mood';

import { FieldSession } from '../src/content/session';
import { store } from '../src/content/store';

class Textarea {
  value = 'some words here';
  getAttribute() { return null; }
}

function stubField() {
  vi.stubGlobal('HTMLElement', Textarea);
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLTextAreaElement', Textarea);
  vi.stubGlobal('location', { hostname: 'example.test', pathname: '/' });
}

const counts = (c = 0, cl = 0, e = 0, d = 0) => ({ correctness: c, clarity: cl, engagement: e, delivery: d });

describe('the buddy mood', () => {
  it('sleeps when paused, whatever else is going on', () => {
    expect(moodFor({ paused: true, busy: true, counts: counts(3) })).toBe('asleep');
  });

  it('glances while a check runs', () => {
    expect(moodFor({ paused: false, busy: true, counts: counts(2) })).toBe('checking');
  });

  it('is surprised by mistakes, curious about other ideas, and clear otherwise', () => {
    expect(moodFor({ paused: false, busy: false, counts: counts(1, 4) })).toBe('surprised');
    expect(moodFor({ paused: false, busy: false, counts: counts(0, 0, 1) })).toBe('curious');
    expect(moodFor({ paused: false, busy: false, counts: counts() })).toBe('clear');
  });

  it('is upset when the AI check failed, once nothing is running', () => {
    expect(moodFor({ paused: false, busy: false, error: true, counts: counts(2) })).toBe('error');
    expect(moodFor({ paused: false, busy: true, error: true, counts: counts() })).toBe('checking');
    expect(moodFor({ paused: true, busy: false, error: true, counts: counts() })).toBe('asleep');
  });

  it('cancels the celebration on the next changed field value', () => {
    stubField();
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback());
    const field = new Textarea();
    const session = new FieldSession(field as unknown as HTMLTextAreaElement);
    try {
      store.session = session;
      store.done = true;
      session.sync();
      session.remerge();
      expect(store.done).toBe(true);
      field.value += ' again';
      session.sync();
      expect(store.done).toBe(false);
    } finally {
      session.dispose();
      store.session = null;
      store.done = false;
      vi.unstubAllGlobals();
    }
  });

  it('holds a rewrite through its automatic checks and then shows their result', () => {
    const state = { paused: false, busy: true, done: true, counts: counts(1) };
    expect(moodFor(state)).toBe('done');
    expect(moodFor({ ...state, busy: false })).toBe('done');
    expect(moodFor({ ...state, busy: false, done: false })).toBe('surprised');
    expect(moodFor({ ...state, paused: true })).toBe('asleep');
  });
});

describe('counts and summaries', () => {
  it('counts by kind and picks the most pressing kind', () => {
    const c = kindCounts([{ category: 'clarity' }, { category: 'delivery' }, { category: 'clarity' }]);
    expect(c).toEqual(counts(0, 2, 0, 1));
    expect(totalOf(c)).toBe(3);
    expect(leadKind(c)).toBe('clarity');
    expect(leadKind(counts(1, 5))).toBe('correctness');
    expect(leadKind(counts())).toBeNull();
  });

  it('writes plain summaries', () => {
    expect(summarize(counts())).toBe('');
    expect(summarize(counts(1))).toBe('1 mistake');
    expect(summarize(counts(2, 3))).toBe('2 mistakes and 3 clarity ideas');
    expect(summarize(counts(1, 1, 2, 1))).toBe('1 mistake, 1 clarity idea, 2 engagement ideas and 1 delivery idea');
    expect(kindPhrase('delivery', 4)).toBe('4 delivery ideas');
  });

  it('spots the rate-limit message', () => {
    expect(isRateLimited('Rate limit reached. Checking resumes in about 30 seconds.')).toBe(true);
    expect(isRateLimited('The key was rejected.')).toBe(false);
  });
});

describe('when the buddy shows its error mood', () => {
  it('follows a failed AI check, a failed rewrite in the panel and a toolbar error', () => {
    expect(aiFailed({ check: 'error' })).toBe(true);
    expect(aiFailed({ check: 'ready', rewrite: true })).toBe(true);
    expect(aiFailed({ check: 'ready', toolbar: 'error' })).toBe(true);
  });

  it('stays out of it otherwise', () => {
    expect(aiFailed({ check: 'ready', rewrite: false, toolbar: 'result' })).toBe(false);
    expect(aiFailed({})).toBe(false);
  });

  it('gives way to checking', () => {
    expect(moodFor({ paused: false, busy: true, counts: counts(), error: true })).toBe('checking');
    expect(moodFor({ paused: false, busy: false, counts: counts(2), error: true })).toBe('error');
  });

  describe('during a celebration', () => {
    const withSession = (run: (session: FieldSession) => void) => {
      stubField();
      vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback());
      const session = new FieldSession(new Textarea() as unknown as HTMLTextAreaElement);
      try {
        store.session = session;
        run(session);
      } finally {
        session.dispose();
        store.session = null;
        store.done = false;
        vi.unstubAllGlobals();
      }
    };

    it('survives field observation pausing for an editor replacement', () => withSession((session) => {
      store.celebrate();
      session.pause();
      store.session = null;
      store.update();
      expect(store.done).toBe(true);
    }));

    it('an error that arrives interrupts it immediately', () => withSession((session) => {
      store.celebrate();
      store.update();
      expect(store.done).toBe(true);
      session.ai = { state: 'error', message: 'The provider is down.' };
      store.update();
      expect(store.done).toBe(false);
    }));

    it('an error left from before it began does not cancel it', () => withSession((session) => {
      session.ai = { state: 'error', message: 'The provider is down.' };
      store.celebrate();
      store.update();
      expect(store.done).toBe(true);
      expect(moodFor({ paused: false, busy: false, counts: counts(), error: store.aiFailed(), done: store.done })).toBe('done');
    }));

    it('a new error in place of the old one interrupts it', () => withSession((session) => {
      session.ai = { state: 'error', message: 'The provider is down.' };
      store.celebrate();
      session.ai = { state: 'error', message: 'The provider is still down.' };
      store.update();
      expect(store.done).toBe(false);
    }));
  });
});

describe('review filters', () => {
  const plain = { category: 'correctness' as const };
  const fact = { category: 'clarity' as const, kind: 'fact' as const };
  const tell = { category: 'engagement' as const, kind: 'ai-tell' as const };
  it('shows everything under All', () => {
    for (const s of [plain, fact, tell]) expect(matchesFilter(s, 'all')).toBe(true);
  });
  it('matches fact checks and generic phrasing by their own kind', () => {
    expect(matchesFilter(fact, 'fact')).toBe(true);
    expect(matchesFilter(tell, 'fact')).toBe(false);
    expect(matchesFilter(tell, 'ai-tell')).toBe(true);
    expect(matchesFilter(plain, 'ai-tell')).toBe(false);
  });
  it('keeps the category filters to ordinary suggestions', () => {
    expect(matchesFilter(plain, 'correctness')).toBe(true);
    expect(matchesFilter(fact, 'clarity')).toBe(false);
    expect(matchesFilter(tell, 'engagement')).toBe(false);
  });
});

it('drops late checks and cached marks when resuming under another provider revision', async () => {
  vi.useFakeTimers();
  stubField();
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback());
  const sendMessage = vi.fn();
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
  const previous = store.settings;
  store.settings = { ...previous, providerRevision: 'first', configured: true, localChecks: false, aiChecks: true };
  const session = new FieldSession(new Textarea() as unknown as HTMLTextAreaElement);
  const suggestion = { original: 'some', replacements: ['several'], category: 'clarity', start: 0, end: 4 };
  let complete!: (reply: unknown) => void;
  try {
    sendMessage.mockResolvedValueOnce({ ok: true, data: [suggestion] });
    await vi.advanceTimersByTimeAsync(2000);
    expect(session.suggestions).toHaveLength(1);
    sendMessage.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    session.resume();
    await vi.advanceTimersByTimeAsync(1);
    session.pause();
    store.settings = { ...store.settings, providerRevision: 'second' };
    session.resume();
    expect(session.suggestions).toHaveLength(0);
    complete({ ok: true, data: [suggestion] });
    await Promise.resolve();
    expect(session.suggestions).toHaveLength(0);
  } finally {
    session.dispose();
    store.settings = previous;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('cancels a check under way when its field is left, and only then', async () => {
  vi.useFakeTimers();
  stubField();
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback());
  const sendMessage = vi.fn(async (_req: { type: string; fieldId?: number }): Promise<unknown> => ({ ok: true, data: [] }));
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
  const previous = store.settings;
  store.settings = { ...previous, configured: true, localChecks: false, aiChecks: true };
  const session = new FieldSession(new Textarea() as unknown as HTMLTextAreaElement);
  const requests = (type: string) => sendMessage.mock.calls.map(([r]) => r).filter((r) => r.type === type);
  try {
    await vi.advanceTimersByTimeAsync(2000);
    session.pause();
    expect(requests('check')).toHaveLength(1);
    expect(requests('cancel-check')).toHaveLength(0);

    sendMessage.mockImplementationOnce(() => new Promise(() => {}));
    session.resume();
    await vi.advanceTimersByTimeAsync(1);
    expect(session.ai.state).toBe('checking');
    session.pause();
    expect(session.ai.state).toBe('idle');
    expect(requests('cancel-check')).toEqual([{ type: 'cancel-check', fieldId: requests('check')[1]!.fieldId }]);
    session.pause();
    expect(requests('cancel-check')).toHaveLength(1);

    // After an update Chrome throws from sendMessage itself; leaving a field must survive that.
    sendMessage.mockImplementationOnce(() => new Promise(() => {}));
    session.resume();
    await vi.advanceTimersByTimeAsync(1);
    sendMessage.mockImplementation(() => { throw new Error('Extension context invalidated.'); });
    expect(() => session.pause()).not.toThrow();
  } finally {
    session.dispose();
    store.settings = previous;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
