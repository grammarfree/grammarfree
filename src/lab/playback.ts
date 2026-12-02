/* How the lab plays a model: each group of folds takes PER_FOLD seconds (longer for a many-hinge step), then rests. */

/** Seconds a model takes to play, per group of folds. */
export const PER_FOLD = 0.85;
/** And the rest between one fold and the next, so each reads as its own move. */
export const HOLD_FOLD = 0.22;

export interface Timeline {
  /** Seconds at which each group starts and how long it plays. */
  starts: number[];
  lens: number[];
  total: number;
}

/** The play timeline for groups of `stretch` folds each (the first group starts at 0, the last ends at `total`). */
export function timelineOf(stretch: readonly number[]): Timeline {
  const lens = stretch.map((x) => PER_FOLD * x);
  const starts = lens.map((_, g) => lens.slice(0, g).reduce((a, l) => a + l + HOLD_FOLD, 0));
  const total = lens.length ? starts[lens.length - 1]! + lens[lens.length - 1]! : 0;
  return { starts, lens, total };
}

/** Seconds along the timeline for a fold progress of 0..1 (groups run equal shares of it). */
export function timeAt(t: Timeline, fold: number): number {
  const n = t.lens.length;
  if (!n) return 0;
  const f = Math.min(1, Math.max(0, fold)) * n;
  const g = Math.min(n - 1, Math.floor(f));
  return t.starts[g]! + (f - g) * t.lens[g]!;
}

/** The fold progress at `seconds`; the rests between groups hold the earlier group's end. */
export function foldAtTime(t: Timeline, seconds: number): number {
  const n = t.lens.length;
  if (!n) return 0;
  const s = Math.min(t.total, Math.max(0, seconds));
  let g = 0;
  while (g + 1 < n && s >= t.starts[g + 1]!) g++;
  return (g + Math.min(1, Math.max(0, (s - t.starts[g]!) / t.lens[g]!))) / n;
}
