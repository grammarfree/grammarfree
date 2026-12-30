import { describe, expect, it } from 'vitest';
import { checkSystemPrompt, cleanRewrite, extractJson, parseCheck, type Para } from '../src/core/prompt';
import { DEFAULT_SETTINGS } from '../src/core/storage';

const paras: Para[] = [
  { id: 0, offset: 0, text: 'This are a test. This are fine.' },
  { id: 1, offset: 32, text: 'Their going home.' },
];
const item = (o: Record<string, unknown>) => ({ p: 0, title: 't', explanation: 'e', category: 'correctness', ...o });

describe('parseCheck', () => {
  it('reads the structured object and maps offsets through paragraphs', () => {
    const raw = JSON.stringify({ suggestions: [item({ p: 1, original: 'Their', replacements: ["They're"] })] });
    const [s] = parseCheck(raw, paras);
    expect(s).toMatchObject({ start: 32, end: 37, replacements: ["They're"], source: 'ai' });
  });

  it('accepts a bare array inside fences and a single "replacement"', () => {
    const raw = '```json\n[{"p":0,"original":"This are","replacement":"This is"}]\n```';
    expect(parseCheck(raw, paras)[0]).toMatchObject({ start: 0, replacements: ['This is'], title: 'Correct this' });
  });

  it('maps repeated originals to successive occurrences', () => {
    const raw = JSON.stringify([item({ original: 'This are', replacements: ['This is'] }), item({ original: 'This are', replacements: ['This is'] })]);
    expect(parseCheck(raw, paras).map((s) => s.start)).toEqual([0, 17]);
  });

  it('falls back to another paragraph when the id is wrong', () => {
    const raw = JSON.stringify([item({ p: 0, original: 'Their', replacements: ["They're"] })]);
    expect(parseCheck(raw, paras)[0]?.start).toBe(32);
  });

  it('drops hallucinations, no-ops, dictionary words and overlaps', () => {
    const raw = JSON.stringify([
      item({ original: 'nope', replacements: ['x'] }),
      item({ original: 'test', replacements: ['test'] }),
      item({ p: 1, original: 'Their', replacements: ['There'] }),
      item({ original: 'This are a', replacements: ['This is a'] }),
      item({ original: 'are a test', replacements: ['is a test'] }),
    ]);
    const out = parseCheck(raw, paras, ['their']);
    expect(out.map((s) => s.original)).toEqual(['This are a']);
  });

  it('gives the same id to the same suggestion', () => {
    const raw = JSON.stringify([item({ original: 'This are', replacements: ['This is'] })]);
    expect(parseCheck(raw, paras)[0]?.id).toBe(parseCheck(raw, paras)[0]?.id);
  });
});

describe('prompts', () => {
  it('only lists enabled categories and includes the dictionary', () => {
    const p = checkSystemPrompt({ ...DEFAULT_SETTINGS, categories: { clarity: false, engagement: true, delivery: false }, dictionary: ['Kubernetes'] }, DEFAULT_SETTINGS.goals);
    expect(p).toContain('- engagement:');
    expect(p).not.toContain('- clarity:');
    expect(p).toContain('Kubernetes');
  });

  it('asks for other languages to be checked in their own language, not translated', () => {
    expect(checkSystemPrompt(DEFAULT_SETTINGS, DEFAULT_SETTINGS.goals)).toMatch(/own language's rules.*never translate/);
  });

  it('extracts JSON from chatter and cleans rewrites', () => {
    expect(extractJson('Sure! {"a":1} hope that helps')).toEqual({ a: 1 });
    expect(cleanRewrite('```\n"Hello there."\n```')).toBe('Hello there.');
    expect(cleanRewrite('He said "hi" to me.')).toBe('He said "hi" to me.');
  });
});

it('refuses malformed items and bounded recovery never extracts a nested empty list', () => {
  for (const raw of ['{bad:[]}', '{"suggestions":[null]}', '{"suggestions":[{"original":"word","replacements":1}]}', '['.repeat(100_000)]) {
    expect(() => parseCheck(raw, paras)).toThrow('invalid suggestions');
  }
});
