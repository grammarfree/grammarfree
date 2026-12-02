import { describe, expect, it } from 'vitest';
import { checkable, ownerChoice } from '../src/content/geometry';
import { flaggedAt } from '../src/content/text';

type Node = { getAttribute(name: string): string | null; parentElement: Node | null };

/** A minimal element: attributes and a parent, which is all the field checks read. */
function node(attrs: Record<string, string> = {}, parent: Node | null = null): Node {
  return { getAttribute: (n) => attrs[n] ?? null, parentElement: parent };
}

describe('data-grammarfree', () => {
  it('checks ordinary fields', () => {
    expect(checkable(node())).toBe(true);
    expect(ownerChoice(node())).toBeNull();
  });

  it('leaves spellcheck="false" and other opt-outs alone by default', () => {
    expect(checkable(node({ spellcheck: 'false' }))).toBe(false);
    expect(checkable(node({ 'data-gramm': 'false' }))).toBe(false);
  });

  it('"on" on the field forces checking, even with spellcheck="false"', () => {
    expect(checkable(node({ spellcheck: 'false', 'data-grammarfree': 'on' }))).toBe(true);
  });

  it('"on" on an ancestor forces checking too', () => {
    const form = node({ 'data-grammarfree': 'on' });
    expect(checkable(node({ spellcheck: 'false' }, node({}, form)))).toBe(true);
  });

  it('"off" turns checking off', () => {
    expect(checkable(node({ 'data-grammarfree': 'off' }))).toBe(false);
    expect(checkable(node({}, node({ 'data-grammarfree': 'off' })))).toBe(false);
  });

  it('the closer attribute wins', () => {
    const on = node({ 'data-grammarfree': 'on' });
    const off = node({ 'data-grammarfree': 'off' });
    expect(checkable(node({}, node({ 'data-grammarfree': 'off' }, on)))).toBe(false);
    expect(checkable(node({ spellcheck: 'false' }, node({ 'data-grammarfree': 'on' }, off)))).toBe(true);
    expect(ownerChoice(node({ 'data-grammarfree': 'off' }, on))).toBe('off');
  });

  it('ignores other values', () => {
    expect(ownerChoice(node({ 'data-grammarfree': 'yes' }, node({ 'data-grammarfree': 'on' })))).toBe('on');
    expect(checkable(node({ spellcheck: 'false', 'data-grammarfree': '' }))).toBe(false);
  });

  it('skips personal info, address, phone, payment, and password-manager inputs', () => {
    const input = (attrs: Record<string, string>) => ({ ...node(attrs), tagName: 'INPUT' });
    expect(checkable(input({ id: 'support-name', name: 'name' }))).toBe(false);
    expect(checkable(input({ placeholder: 'Full name' }))).toBe(false);
    expect(checkable(input({ autocomplete: 'given-name' }))).toBe(false);
    expect(checkable(input({ autocomplete: 'street-address' }))).toBe(false);
    expect(checkable(input({ autocomplete: 'tel' }))).toBe(false);
    expect(checkable(input({ autocomplete: 'cc-number' }))).toBe(false);
    expect(checkable(input({ name: 'postal_code' }))).toBe(false);
    expect(checkable(input({ name: 'phone_number' }))).toBe(false);
    expect(checkable(input({ 'data-1p-ignore': '' }))).toBe(false);
    expect(checkable(input({ 'data-com-onepassword-filled': 'light' }))).toBe(false);
    expect(checkable(input({ role: 'searchbox' }))).toBe(false);
    // Real prose inputs stay checkable, and data-grammarfree="on" always overrides.
    expect(checkable(input({ id: 'mail-subject', placeholder: 'Subject' }))).toBe(true);
    expect(checkable(input({ id: 'support-help', placeholder: 'How can we help?' }))).toBe(true);
    expect(checkable(input({ id: 'support-name', 'data-grammarfree': 'on' }))).toBe(true);
  });
});

describe('flaggedAt', () => {
  const text = 'Teh cat sat on teh mat today.';
  const list = [
    { id: 'a', start: 0, end: 3 }, // Teh
    { id: 'b', start: 8, end: 14 }, // sat on
    { id: 'c', start: 15, end: 18 }, // teh
  ];
  const at = (start: number, end: number) => flaggedAt(list, { start, end }, text)?.id ?? null;

  it('finds the flagged word under a click', () => {
    expect(at(1, 1)).toBe('a');
    expect(at(14, 14)).toBe('b');
    expect(at(22, 22)).toBeNull();
  });

  it('opens a card for a selection of a flagged word or phrase', () => {
    expect(at(0, 3)).toBe('a');
    // A drag that takes in the space after the word.
    expect(at(0, 4)).toBe('a');
    expect(at(15, 18)).toBe('c');
    expect(at(8, 14)).toBe('b');
    // A double-click on one word of a flagged phrase.
    expect(at(8, 11)).toBe('b');
  });

  it('leaves wider selections to the toolbar', () => {
    expect(at(0, 7)).toBeNull();
    expect(at(4, 18)).toBeNull();
    expect(at(0, 29)).toBeNull();
    // Several words inside a flagged phrase.
    expect(at(9, 13)).toBeNull();
  });
});
