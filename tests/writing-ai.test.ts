import { describe, expect, it } from 'vitest';
import { detectAiTells } from '../src/core/aitells';
import { parseCheck } from '../src/core/prompt';

const SAMPLE = "In today's ever-evolving landscape, we delve into the Eiffel Tower, built in 1925.";

describe('detectAiTells', () => {
  it('finds stock phrases with exact spans and no rewrite', () => {
    const found = detectAiTells(SAMPLE, false);
    expect(found.map((f) => f.original)).toEqual(expect.arrayContaining(["In today's ever-evolving landscape", 'delve into']));
    for (const f of found) {
      expect(SAMPLE.slice(f.start, f.end)).toBe(f.original);
      expect(f.replacements).toEqual([]);
      expect(f.kind).toBe('ai-tell');
    }
  });
  it('invites connecting a provider only when none is', () => {
    expect(detectAiTells(SAMPLE, false)[0]!.explanation).toMatch(/Connect an AI provider/);
    expect(detectAiTells(SAMPLE, true)[0]!.explanation).not.toMatch(/Connect an AI provider/);
  });
  it('leaves plain writing alone', () => {
    expect(detectAiTells('We shipped the fix on Tuesday.', false)).toEqual([]);
  });
});

describe('parseCheck kinds', () => {
  const paras = [{ id: 0, offset: 0, text: SAMPLE }];
  const reply = JSON.stringify({
    suggestions: [
      { p: 0, original: 'built in 1925', replacements: [], title: 'Check this date', explanation: 'I think it opened in 1889; verify.', category: 'clarity', kind: 'fact' },
      { p: 0, original: 'we delve into', replacements: ['we look at'], title: 'Plainer verb', explanation: 'Stock word.', category: 'engagement', kind: 'ai-tell' },
      { p: 0, original: 'Eiffel', replacements: [], title: 'x', explanation: 'no fix, not a fact', category: 'clarity' },
    ],
  });
  it('keeps fact checks without a fix and drops other fix-less items', () => {
    const out = parseCheck(reply, paras);
    expect(out.map((o) => o.kind)).toEqual(['ai-tell', 'fact']);
    expect(out.find((o) => o.kind === 'fact')!.replacements).toEqual([]);
  });
});

describe('Engine.check with the writing helpers', () => {
  it('sends the rules to the provider and returns fact and ai-tell cards through the pipeline', async () => {
    const { Engine } = await import('../src/core/engine');
    const { DEFAULT_SETTINGS } = await import('../src/core/storage');
    const text = "In today's ever-evolving landscape, the Eiffel Tower was completed in 1925.";
    const complete = async (system: string) => {
      expect(system).toMatch(/Never invent a source/);
      return JSON.stringify({
        suggestions: [
          { p: 0, original: 'completed in 1925', replacements: [], title: 'Check this date', explanation: 'I believe it opened in 1889, but verify against a primary source.', category: 'clarity', kind: 'fact' },
          { p: 0, original: "In today's ever-evolving landscape,", replacements: [''], title: 'Cut the stock opener', explanation: 'It fits any topic and says nothing.', category: 'engagement', kind: 'ai-tell' },
        ],
      });
    };
    const out = await new Engine(() => ({ complete })).check(text, { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' } });
    expect(out.map((o) => [o.kind, o.original])).toEqual([
      ['ai-tell', "In today's ever-evolving landscape,"],
      ['fact', 'completed in 1925'],
    ]);
  });
});
