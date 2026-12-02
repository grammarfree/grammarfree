import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARET_DELAY, CaretCard, markAtCaret } from '../src/content/caret';

const marks = [
  { id: 'a', start: 4, end: 9 },
  { id: 'b', start: 9, end: 14 },
  { id: 'c', start: 20, end: 25 },
];

describe('the mark under the caret', () => {
  it('finds the mark the caret is inside, at either end of it', () => {
    expect(markAtCaret(marks, { start: 6, end: 6 })?.id).toBe('a');
    expect(markAtCaret(marks, { start: 4, end: 4 })?.id).toBe('a');
    expect(markAtCaret(marks, { start: 25, end: 25 })?.id).toBe('c');
  });

  it('prefers the mark the caret is strictly inside over one it only touches', () => {
    expect(markAtCaret(marks, { start: 9, end: 9 })?.id).toBe('a');
    expect(markAtCaret(marks, { start: 11, end: 11 })?.id).toBe('b');
  });

  it('finds nothing between marks, with a selection or without a caret', () => {
    expect(markAtCaret(marks, { start: 16, end: 16 })).toBeNull();
    expect(markAtCaret(marks, { start: 5, end: 8 })).toBeNull();
    expect(markAtCaret(marks, null)).toBeNull();
    expect(markAtCaret([], { start: 0, end: 0 })).toBeNull();
  });
});

describe('opening a card from the caret', () => {
  let caret: string | null | undefined;
  let shown: string | null;
  let on: boolean;
  let opened: string[];
  let closed: number;
  let card: CaretCard;

  beforeEach(() => {
    vi.useFakeTimers();
    caret = null;
    shown = null;
    on = true;
    opened = [];
    closed = 0;
    card = new CaretCard({
      lookup: () => caret,
      openId: () => shown,
      open: (id) => {
        opened.push(id);
        shown = id;
      },
      close: () => {
        closed++;
        shown = null;
      },
      enabled: () => on,
    });
  });
  afterEach(() => vi.useRealTimers());

  const rest = (id: string | null | undefined) => {
    caret = id;
    card.moved();
  };

  it('opens the card after the pause, not before', () => {
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY - 1);
    expect(opened).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(opened).toEqual(['a']);
  });

  it('restarts the wait on each keystroke, so fast typing in the word opens nothing', () => {
    for (let i = 0; i < 6; i++) {
      rest('a');
      vi.advanceTimersByTime(CARET_DELAY - 50);
    }
    expect(opened).toEqual([]);
    vi.advanceTimersByTime(50);
    expect(opened).toEqual(['a']);
  });

  it('does not open if the caret moved off the word during the wait', () => {
    rest('a');
    vi.advanceTimersByTime(200);
    rest(null);
    vi.advanceTimersByTime(1000);
    expect(opened).toEqual([]);
  });

  it('never opens the mark the caret started in once it has moved elsewhere unnoticed, and waits afresh for the new one', () => {
    rest('a');
    vi.advanceTimersByTime(200);
    caret = 'c'; // moved without a notification
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual([]);
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual(['c']);
  });

  it('closes the card when the caret leaves its mark, and swaps it when it enters another', () => {
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY);
    rest(null);
    expect(shown).toBeNull();
    expect(closed).toBe(1);
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY);
    rest('c');
    expect(shown).toBeNull();
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual(['a', 'a', 'c']);
  });

  it('leaves an open card alone while the caret stays in its mark', () => {
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY);
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY * 3);
    expect(opened).toEqual(['a']);
    expect(closed).toBe(0);
  });

  it('does not reopen a card put away with Escape until the caret leaves and comes back', () => {
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY);
    shown = null;
    card.escaped('a');
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY * 3);
    expect(opened).toEqual(['a']);
    rest(null);
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual(['a', 'a']);
  });

  it('ignores a selection: no open, and the selection\'s own card stays', () => {
    shown = 'a';
    rest(undefined);
    vi.advanceTimersByTime(CARET_DELAY * 2);
    expect(closed).toBe(0);
    expect(opened).toEqual([]);
    rest(undefined);
    shown = null;
    caret = 'c';
    card.moved();
    caret = undefined; // text gets selected during the wait
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual([]);
  });

  it('does nothing while off: paused, site off, or focus outside the field', () => {
    on = false;
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY * 2);
    expect(opened).toEqual([]);
    on = true;
    rest('a');
    on = false; // paused during the wait
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual([]);
  });

  it('cancel drops a pending open and forgets an Escape', () => {
    rest('a');
    card.cancel();
    vi.advanceTimersByTime(CARET_DELAY * 2);
    expect(opened).toEqual([]);
    card.escaped('a');
    card.cancel();
    rest('a');
    vi.advanceTimersByTime(CARET_DELAY);
    expect(opened).toEqual(['a']);
  });

  describe('marksChanged', () => {
    it('opens the card of a word marked after the caret came to rest in it', () => {
      rest(null); // the rebase dropped the mark under the caret: nothing to wait for
      vi.advanceTimersByTime(CARET_DELAY * 2);
      expect(opened).toEqual([]);
      caret = 'a'; // the check finished and marked the word
      card.marksChanged();
      vi.advanceTimersByTime(CARET_DELAY - 1);
      expect(opened).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(opened).toEqual(['a']);
    });

    it('does not re-trigger a card already open for the same mark, nor close one', () => {
      shown = 'a';
      caret = 'a';
      card.marksChanged();
      vi.advanceTimersByTime(CARET_DELAY * 2);
      expect(opened).toEqual([]);
      caret = null; // a card opened by a click, caret elsewhere
      card.marksChanged();
      vi.advanceTimersByTime(CARET_DELAY * 2);
      expect(closed).toBe(0);
    });

    it('keeps Escape\'s suppression, and a wait already running', () => {
      caret = 'a';
      card.escaped('a');
      card.marksChanged();
      vi.advanceTimersByTime(CARET_DELAY * 2);
      expect(opened).toEqual([]);
      card.cancel();
      card.moved();
      vi.advanceTimersByTime(CARET_DELAY - 10);
      card.marksChanged(); // must not push the wait back
      vi.advanceTimersByTime(10);
      expect(opened).toEqual(['a']);
    });

    it('does nothing with a selection, or while off', () => {
      caret = undefined;
      card.marksChanged();
      on = false;
      caret = 'a';
      card.marksChanged();
      vi.advanceTimersByTime(CARET_DELAY * 2);
      expect(opened).toEqual([]);
    });
  });
});
