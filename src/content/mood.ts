import { CATEGORIES, type Category, type ReviewFilter, type Suggestion } from '../core/types';
import { CELEBRATION_FOR } from '../ui/buddy/timing';
import type { Mood } from '../ui/Buddy';

export type KindCounts = Record<Category, number>;

export function kindCounts(list: readonly Pick<Suggestion, 'category'>[]): KindCounts {
  const out: KindCounts = { correctness: 0, clarity: 0, engagement: 0, delivery: 0 };
  for (const s of list) out[s.category]++;
  return out;
}

/** The most pressing kind present (mistakes first), or null when there are none. */
export const leadKind = (counts: KindCounts): Category | null => CATEGORIES.find((c) => counts[c] > 0) ?? null;

export const totalOf = (counts: KindCounts) => CATEGORIES.reduce((n, c) => n + counts[c], 0);

/** Milliseconds the buddy stays "done" after a rewrite lands, before it goes back to what the writing needs. */
export const DONE_FOR = CELEBRATION_FOR * 1000;

/**
 * The buddy's face. Done (a paper plane) just after a rewrite lands; asleep when
 * nothing can check this field right now; checking while a check runs; upset when
 * the last AI check failed; surprised by mistakes; curious about other ideas;
 * else clear.
 */
/** The AI let the writer down just now: its check failed, or a rewrite they asked for did. */
export function aiFailed(state: { check?: string; rewrite?: boolean; toolbar?: string }): boolean {
  return state.check === 'error' || !!state.rewrite || state.toolbar === 'error';
}

export function moodFor(state: { paused: boolean; busy: boolean; counts: KindCounts; error?: boolean; done?: boolean }): Mood {
  if (state.paused) return 'asleep';
  if (state.done) return 'done';
  if (state.busy) return 'checking';
  if (state.error) return 'error';
  if (state.counts.correctness > 0) return 'surprised';
  if (totalOf(state.counts) > 0) return 'curious';
  return 'clear';
}

const NOUN: Record<Category, [string, string]> = {
  correctness: ['mistake', 'mistakes'],
  clarity: ['clarity idea', 'clarity ideas'],
  engagement: ['engagement idea', 'engagement ideas'],
  delivery: ['delivery idea', 'delivery ideas'],
};

export const kindPhrase = (c: Category, n: number) => `${n} ${NOUN[c][n === 1 ? 0 : 1]}`;

/** "2 mistakes and 3 clarity ideas"; an empty string when there is nothing. */
export function summarize(counts: KindCounts): string {
  const parts = CATEGORIES.filter((c) => counts[c] > 0).map((c) => kindPhrase(c, counts[c]));
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Our own rate-limit message from the background worker (see core/engine.ts). */
export const isRateLimited = (message: string, code?: string) => code ? code === 'rate-limit' : /rate limit/i.test(message);

/** Fact checks and generic phrasing have filters of their own; the category filters leave them out. */
export function matchesFilter(s: Pick<Suggestion, 'category' | 'kind'>, f: ReviewFilter): boolean {
  if (f === 'all') return true;
  if (f === 'fact' || f === 'ai-tell') return s.kind === f;
  return s.category === f && !s.kind;
}
