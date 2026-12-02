import { describe, expect, it } from 'vitest';
import { DICTIONARY_MAX, exportWords, importWords } from '../src/core/dictionary';

describe('dictionary files', () => {
  it('exports one word per line, sorted', () => {
    expect(exportWords(['zebra', 'Apple', 'mango'])).toBe('Apple\nmango\nzebra\n');
  });

  it('imports a text export and merges without repeats', () => {
    const res = importWords('Kubernetes\n\ngrammarfree\r\nkubernetes\n', ['Grammarfree']);
    expect(res).toEqual({ ok: true, words: ['Grammarfree', 'Kubernetes'], added: 1, skipped: 0 });
  });

  it('round-trips', () => {
    const words = ['naïve', 'Zoë', "o'clock"];
    const res = importWords(exportWords(words), []);
    expect(res.ok && [...res.words].sort()).toEqual([...words].sort());
  });

  it('imports a JSON list or an object with words, skipping what is not a word', () => {
    const res = importWords(JSON.stringify(['alpha', 3, '', 'x'.repeat(65), 'beta']), []);
    expect(res).toEqual({ ok: true, words: ['alpha', 'beta'], added: 2, skipped: 2 });
    const obj = importWords(JSON.stringify({ words: ['gamma'] }), []);
    expect(obj.ok && obj.words).toEqual(['gamma']);
  });

  it('explains what is wrong with a bad file', () => {
    expect(importWords('   ', [])).toEqual({ ok: false, error: 'The file is empty.' });
    expect(importWords('[1,', [])).toMatchObject({ ok: false, error: expect.stringContaining("can't be read") });
    expect(importWords('{"nope":1}', [])).toMatchObject({ ok: false, error: expect.stringContaining('Expected a list') });
    const many = Array.from({ length: DICTIONARY_MAX + 1 }, (_, i) => `w${i}`).join('\n');
    expect(importWords(many, [])).toMatchObject({ ok: false, error: expect.stringContaining(`up to ${DICTIONARY_MAX}`) });
  });
});
