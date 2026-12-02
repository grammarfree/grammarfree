import { describe, expect, it } from 'vitest';
import { countWords, minutesLabel, syllables, textStats, writingScore } from '../src/content/insights';

describe('textStats', () => {
  it('counts words, sentences and long sentences', () => {
    const st = textStats("It's late. We should go home now!\nSee you tomorrow");
    expect(st.words).toBe(10);
    expect(st.sentences).toBe(3);
    expect(st.longSentences).toBe(0);
    expect(st.flesch).toBeGreaterThan(70);
  });

  it('is all zeros for empty text', () => {
    const st = textStats('   ');
    expect([st.words, st.sentences, st.flesch]).toEqual([0, 0, 0]);
  });

  it('counts hyphenated words and contractions once', () => {
    expect(countWords("well-known don't stop")).toBe(3);
  });
});

describe('syllables', () => {
  it('estimates common words', () => {
    expect(syllables('cat')).toBe(1);
    expect(syllables('table')).toBe(2);
    expect(syllables('readability')).toBeGreaterThanOrEqual(4);
  });
});

describe('writingScore', () => {
  it('is 100 with nothing open and drops more for mistakes than for style', () => {
    expect(writingScore([], 100)).toBe(100);
    const mistakes = writingScore([{ category: 'correctness' }, { category: 'correctness' }], 100);
    const style = writingScore([{ category: 'engagement' }, { category: 'engagement' }], 100);
    expect(mistakes).toBeLessThan(style);
    expect(style).toBeLessThan(100);
  });

  it('stays within 0 to 100', () => {
    expect(writingScore(Array(50).fill({ category: 'correctness' }), 10)).toBe(0);
  });
});

describe('minutesLabel', () => {
  it('reads naturally', () => {
    expect(minutesLabel(0.05)).toBe('Under 10 seconds');
    expect(minutesLabel(0.5)).toBe('30 seconds');
    expect(minutesLabel(1)).toBe('1 minute');
    expect(minutesLabel(3.4)).toBe('3 minutes');
  });
});
