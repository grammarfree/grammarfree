/*
  Opening a card from the caret. When the caret rests inside a flagged word in the
  field (arrow keys, Home/End, typing), the word's card opens after a short pause,
  without taking focus from the field. Pure state and lookup here, so it can be
  unit-tested; checker.tsx supplies the DOM-facing callbacks.
*/

/** How long the caret must rest in a word before its card opens. */
export const CARET_DELAY = 350;

/**
 * The mark the caret sits in: inside it, or at either end (just after the last
 * letter typed counts). A mark the caret is strictly inside wins over one it only
 * touches, so a word and its neighbour stuck together open the one being edited.
 * Null when text is selected, the caret is unknown or no mark holds it.
 */
export function markAtCaret<T extends { start: number; end: number }>(
  marks: readonly T[],
  sel: { start: number; end: number } | null,
): T | null {
  if (!sel || sel.start !== sel.end) return null;
  const c = sel.start;
  return marks.find((m) => m.start < c && c < m.end) ?? marks.find((m) => m.start <= c && c <= m.end) ?? null;
}

export interface CaretCardHooks {
  /** The mark id under a collapsed caret in the focused field; null when the caret is in no mark; undefined when there is no caret (a selection, no field). */
  lookup(): string | null | undefined;
  /** The id of the card showing now. */
  openId(): string | null;
  open(id: string): void;
  close(): void;
  /** Whether cards may open at all: not paused, the site is on, focus is in the field rather than a card. */
  enabled(): boolean;
}

export class CaretCard {
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The card Escape put away: it stays away until the caret has left its mark. */
  private dismissed: string | null = null;

  constructor(
    private hooks: CaretCardHooks,
    private delay = CARET_DELAY,
  ) {}

  /** Call after anything that can move the caret or change the text: a key, an input, a selection change. */
  moved() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const { hooks } = this;
    if (!hooks.enabled()) return;
    const id = hooks.lookup();
    // A selection (a double-clicked word, a drag) has its own rules; leave its card be.
    if (id === undefined) return;
    if (id !== this.dismissed) this.dismissed = null;
    const shown = hooks.openId();
    // The caret has left the word the card is for.
    if (shown && shown !== id) hooks.close();
    if (!id || id === shown || id === this.dismissed) return;
    // Every call restarts the wait, so typing fast in the word keeps the card away.
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!hooks.enabled() || hooks.openId() === id) return;
      if (hooks.lookup() !== id || id === this.dismissed) return this.moved();
      hooks.open(id);
    }, this.delay);
  }

  /**
   * The field's suggestions changed under a resting caret (a check finished and
   * marked the word being typed). Opens the word's card after the usual wait if
   * the caret is in a mark and no card shows for it; never closes a card, never
   * restarts a wait already running, and leaves Escape's suppression alone.
   */
  marksChanged() {
    const { hooks } = this;
    if (this.timer !== undefined || !hooks.enabled()) return;
    const id = hooks.lookup();
    if (!id || id === hooks.openId() || id === this.dismissed) return;
    this.moved();
  }

  /** The card was closed with Escape: do not open it again until the caret leaves its mark. */
  escaped(id: string | null) {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.dismissed = id;
  }

  /** The field lost focus, the site went off or paused: forget the pending open. */
  cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.dismissed = null;
  }
}
