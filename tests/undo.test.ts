import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OneUndo } from '../src/content/undo';

type Field = 'a' | 'b';
type Step = { field: Field; from: string; to: string };

/** A page with two fields and, as in a browser, one undo history for both. */
function page(a: string) {
  const text = { a, b: '' };
  const el = { a: {} as HTMLElement, b: {} as HTMLElement };
  const heard: { type: string; fn: (e: unknown) => void; signal: AbortSignal }[] = [];
  const steps: Step[] = [];
  let at = 0;
  const p = {
    text,
    focus: 'a' as Field,
    /** What was asked of the browser by script, in order. */
    asked: [] as string[],
    /** The page's own listener, after the extension's. */
    onInput: undefined as ((kind: string) => void) | undefined,
    listeners: () => heard.filter((h) => !h.signal.aborted).length,
    send(type: string, inputType: string | undefined, field: Field) {
      for (const h of [...heard]) if (h.type === type && !h.signal.aborted) h.fn({ type, inputType, isTrusted: true, composedPath: () => [el[field]] });
      if (type === 'input') p.onInput?.(inputType!);
    },
    /** An edit the browser makes. With `join`, it goes into the step before it. */
    edit(field: Field, to: string, join = false) {
      steps.length = at;
      if (join) steps[at - 1]!.to = to;
      else at = steps.push({ field, from: text[field], to });
      text[field] = to;
      p.send('input', 'insertText', field);
    },
    run(command: string) {
      const undo = command === 'undo';
      const step = steps[undo ? at - 1 : at];
      if (!step) return false;
      at += undo ? -1 : 1;
      text[step.field] = undo ? step.from : step.to;
      p.send('input', undo ? 'historyUndo' : 'historyRedo', step.field);
      return true;
    },
    /** The person presses undo or redo. */
    press(command: 'undo' | 'redo') {
      p.send('beforeinput', command === 'undo' ? 'historyUndo' : 'historyRedo', p.focus);
      p.run(command);
      vi.runAllTimers();
      return text.a;
    },
    /** A Fix all in the first field, one edit per text. */
    fixAll(...texts: string[]) {
      const whole = p.start();
      for (const t of texts) whole.step(t, () => p.edit('a', t));
      whole.done();
    },
    start: () => new OneUndo(el.a, () => text.a, () => p.focus === 'a'),
  };
  const ownerDocument = {
    defaultView: { addEventListener: (type: string, fn: (e: unknown) => void, { signal }: { signal: AbortSignal }) => heard.push({ type, fn, signal }) },
    execCommand: (command: string) => {
      p.asked.push(command);
      return p.run(command);
    },
  };
  Object.assign(el.a, { ownerDocument });
  return p;
}

describe('one undo for a Fix all', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('takes every fix back, and brings every fix back, again and again', () => {
    const p = page('a b c');
    p.fixAll('a b C', 'a B C', 'A B C');
    for (let i = 0; i < 2; i++) {
      expect(p.press('undo')).toBe('a b c');
      expect(p.press('redo')).toBe('A B C');
    }
  });

  it('does not take back a later edit that leaves the text one of its fixes did', () => {
    const p = page('a b');
    p.fixAll('a B', 'A B');
    expect(p.press('undo')).toBe('a b');
    p.edit('a', 'a B'); // the same correction, by hand
    p.edit('a', 'a B, more');
    expect(p.press('undo')).toBe('a B');
    expect(p.asked).toEqual(['undo']); // the one that followed the first press
  });

  it('leaves alone what the page put in another field as the first fix was taken back', () => {
    const p = page('a b');
    p.fixAll('a B', 'A B');
    p.onInput = () => {
      p.onInput = undefined;
      p.edit('b', 'typed elsewhere'); // and the focus is back by the time the rest would follow
    };
    expect(p.press('undo')).toBe('a B');
    expect(p.text.b).toBe('typed elsewhere');
    expect(p.asked).toEqual([]);
  });

  it('checks again before every further step', () => {
    const p = page('a b c d');
    p.fixAll('a b c D', 'a b C D', 'a B C D', 'A B C D');
    let heard = 0;
    p.onInput = () => {
      if (++heard === 2) p.edit('b', 'typed elsewhere'); // after the first further step
    };
    expect(p.press('undo')).toBe('a b C D');
    expect(p.text.b).toBe('typed elsewhere');
    expect(p.asked).toEqual(['undo']);
  });

  it('stops when the focus has left the field', () => {
    const p = page('a b');
    p.fixAll('a B', 'A B');
    p.onInput = () => { p.focus = 'b'; };
    expect(p.press('undo')).toBe('a B');
    expect(p.asked).toEqual([]);
  });

  it('is one step per fix once there was input in another field, or a composition began', () => {
    for (const between of [(p: ReturnType<typeof page>) => p.edit('b', 'x'), (p: ReturnType<typeof page>) => p.send('compositionstart', undefined, 'a')]) {
      const p = page('a b');
      p.fixAll('a B', 'A B');
      between(p);
      while (p.text.b) p.press('undo');
      if (p.text.a === 'A B') p.press('undo');
      expect(p.text.a).toBe('a B');
      expect(p.asked).toEqual([]);
      expect(p.press('undo')).toBe('a b');
    }
  });

  it('loses no text typed into the last step', () => {
    const p = page('a b');
    p.fixAll('a B', 'A B');
    p.edit('a', 'A B, typed', true);
    expect(p.press('undo')).toBe('a B');
    expect(p.press('redo')).toBe('A B, typed');
    expect(p.asked).toEqual([]);
  });

  it('takes one further step, and puts it back when it was not one of its fixes', () => {
    const p = page('a');
    p.edit('a', 'a b');
    const whole = p.start();
    // The browser joined the first fix to the typing before it, so one step back from there takes both.
    whole.step('a B', () => p.edit('a', 'a B', true));
    whole.step('A B', () => p.edit('a', 'A B'));
    whole.done();
    expect(p.press('undo')).toBe('a B');
    expect(p.asked).toEqual(['undo', 'redo']);
    expect(p.press('undo')).toBe('a');
    expect(p.asked).toEqual(['undo', 'redo']);
  });

  it('puts nothing back once the page has changed the text itself', () => {
    const p = page('a');
    p.edit('a', 'a b');
    const whole = p.start();
    whole.step('a B', () => p.edit('a', 'a B', true));
    whole.step('A B', () => p.edit('a', 'A B'));
    whole.done();
    p.onInput = () => { if (p.text.a === 'a') p.text.a = 'the page’s own'; };
    expect(p.press('undo')).toBe('the page’s own');
    expect(p.asked).toEqual(['undo']);
  });

  it('is one step per fix when a fix did not go in as expected, or something else went in with it', () => {
    for (const spoil of [(p: ReturnType<typeof page>) => p.edit('a', 'a X'), (p: ReturnType<typeof page>) => { p.edit('a', 'a B'); p.edit('b', 'x'); }]) {
      const p = page('a b');
      const whole = p.start();
      whole.step('a B', () => spoil(p));
      const before = p.text.a;
      whole.step(before.replace('a', 'A'), () => p.edit('a', before.replace('a', 'A')));
      whole.done();
      expect(p.press('undo')).toBe(before);
      expect(p.asked).toEqual([]);
    }
  });

  it('keeps one Fix all in the document, and nothing once that is forgotten', () => {
    const p = page('a b');
    p.fixAll('a B', 'A B');
    p.fixAll('A c', 'C c');
    expect(p.listeners()).toBe(3);
    expect(p.press('undo')).toBe('A B');
    expect(p.press('undo')).toBe('a B');
    expect(p.listeners()).toBe(0);
  });
});
