import { describe, expect, it } from 'vitest';
import { contextAround, diffWords } from '../src/core/diff';

describe('diffWords', () => {
  it('marks only the changed words', () => {
    expect(diffWords("you're help", 'your help')).toEqual([
      { kind: 'del', text: "you're" },
      { kind: 'ins', text: 'your' },
      { kind: 'same', text: ' help' },
    ]);
  });
  it('handles pure deletion', () => {
    expect(diffWords('very very', 'very')).toEqual([{ kind: 'same', text: 'very' }, { kind: 'del', text: ' very' }]);
  });
});

describe('contextAround', () => {
  it('shows a few words either side within the line', () => {
    const t = 'one two three four five six seven\nnext';
    expect(contextAround(t, 14, 18, 2)).toEqual({ before: '…two three ', after: ' five six…' });
  });
});

describe('whitespace in a proof', () => {
  it('shows a removed space as a visible token', async () => {
    const { visibleSpace } = await import('../src/ui/components');
    expect(visibleSpace('  ')).toBe('␣␣');
    expect(visibleSpace(' \n\t')).toBe('␣↵⇥');
    expect(visibleSpace('word ')).toBe('word ');
    expect(visibleSpace('')).toBe('');
  });
});
