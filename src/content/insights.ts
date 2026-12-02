import type { Category, Suggestion } from '../core/types';

export interface TextStats {
  words: number;
  characters: number;
  sentences: number;
  /** Minutes at 238 words per minute (silent reading). */
  readingMinutes: number;
  /** Minutes at 183 words per minute (reading aloud). */
  speakingMinutes: number;
  avgSentenceWords: number;
  avgWordLetters: number;
  /** Sentences over 30 words. */
  longSentences: number;
  uniqueWordShare: number;
  /** Flesch reading ease, 0 to 100; higher is easier. */
  flesch: number;
}

const wordsOf = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];

export const countWords = (text: string) => wordsOf(text).length;

/** Rough English syllable count; good enough for a readability estimate. */
export function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  return Math.max(1, trimmed.match(/[aeiouy]{1,2}/g)?.length ?? 1);
}

export function textStats(text: string): TextStats {
  const words = wordsOf(text);
  const n = words.length;
  const sentences = text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => wordsOf(s).length)
    .filter((c) => c > 0);
  const sentenceCount = Math.max(1, sentences.length);
  const letters = words.reduce((sum, w) => sum + w.length, 0);
  const syl = words.reduce((sum, w) => sum + syllables(w), 0);
  const flesch = n ? 206.835 - 1.015 * (n / sentenceCount) - 84.6 * (syl / n) : 0;
  return {
    words: n,
    characters: text.length,
    sentences: n ? sentences.length : 0,
    readingMinutes: n / 238,
    speakingMinutes: n / 183,
    avgSentenceWords: n ? n / sentenceCount : 0,
    avgWordLetters: n ? letters / n : 0,
    longSentences: sentences.filter((c) => c > 30).length,
    uniqueWordShare: n ? new Set(words.map((w) => w.toLowerCase())).size / n : 0,
    flesch: Math.max(0, Math.min(100, flesch)),
  };
}

export function readabilityLabel(flesch: number): string {
  if (flesch >= 90) return 'Very easy to read. A young teenager would follow it.';
  if (flesch >= 70) return 'Easy to read for almost everyone.';
  if (flesch >= 60) return 'Plain English. Most adults read it comfortably.';
  if (flesch >= 50) return 'Fairly hard to read. Shorter sentences would help.';
  if (flesch >= 30) return 'Hard to read. Suits readers with a college education.';
  return 'Very hard to read. Best for specialists in the subject.';
}

const WEIGHT: Record<Category, number> = { correctness: 4, clarity: 2, engagement: 1.5, delivery: 2 };

/**
 * A 0–100 score from open suggestions per word, weighted so mistakes count
 * more than style. Short texts are judged as if they had 60 words.
 */
export function writingScore(suggestions: Pick<Suggestion, 'category'>[], words: number): number {
  if (!words) return 100;
  const weighted = suggestions.reduce((sum, s) => sum + WEIGHT[s.category], 0);
  return Math.max(0, Math.min(100, Math.round(100 - (weighted * 220) / Math.max(words, 60))));
}

export function minutesLabel(min: number): string {
  if (min < 1 / 6) return 'Under 10 seconds';
  if (min < 1) return `${Math.round((min * 60) / 10) * 10} seconds`;
  const m = Math.round(min);
  return `${m} minute${m === 1 ? '' : 's'}`;
}
