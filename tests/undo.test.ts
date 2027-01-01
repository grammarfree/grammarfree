import { afterEach, describe, expect, it, vi } from 'vitest';
import { undoAsOne } from '../src/content/undo';

describe('one undo for a Fix all', () => {
  afterEach(() => vi.useRealTimers());

  /** A field whose browser undo walks back through `stack`, oldest first. */
  function field(stack: string[]) {
    vi.useFakeTimers();
    let at = stack.length - 1;
    const heard: Record<string, ((e: unknown) => void)[]> = {};
    const send = (type: string, inputType: string) => heard[type]?.forEach((fn) => fn({ inputType, isTrusted: true }));
    const step = (command: string) => {
      const to = at + (command === 'undo' ? -1 : 1);
      if (to < 0 || to >= stack.length) return false;
      at = to;
      send('input', command === 'undo' ? 'historyUndo' : 'historyRedo');
      return true;
    };
    const el = {
      ownerDocument: { execCommand: step },
      addEventListener: (type: string, fn: (e: unknown) => void) => (heard[type] ??= []).push(fn),
    } as unknown as HTMLElement;
    const press = (command: 'undo' | 'redo') => {
      send('beforeinput', command === 'undo' ? 'historyUndo' : 'historyRedo');
      step(command);
      vi.runAllTimers();
      return stack[at];
    };
    return { el, read: () => stack[at]!, press };
  }

  it('takes every fix back, and brings every fix back', () => {
    const { el, read, press } = field(['a b c', 'a b C', 'a B C', 'A B C']);
    undoAsOne(el, read, ['a b c', 'a b C', 'a B C', 'A B C']);
    expect(press('undo')).toBe('a b c');
    expect(press('redo')).toBe('A B C');
  });

  it('keeps text typed into the last step when redoing', () => {
    const { el, read, press } = field(['a b', 'a B', 'A B, typed']);
    undoAsOne(el, read, ['a b', 'a B', 'A B']);
    expect(press('undo')).toBe('a b');
    expect(press('redo')).toBe('A B, typed');
  });

  it('puts back a further step that is not one of its fixes', () => {
    // The browser never took the first fix into its history, so below the second is older typing.
    const { el, read, press } = field(['a', 'a b C', 'a B C']);
    undoAsOne(el, read, ['a b c', 'a b C', 'a B C', 'A B C'].slice(0, 3));
    expect(press('undo')).toBe('a b C');
  });
});
