import { afterEach, expect, it, vi } from 'vitest';
import { fieldFor, forceCheckable, readField, replaceRange, editField } from '../src/content/geometry';
import { insertAtSelection } from '../src/content/edit';
import { autoFixable } from '../src/content/actions';
import type { Suggestion } from '../src/core/types';

class ElementStub {
  isConnected = true;
  isContentEditable = true;
  attrs: Record<string, string> = {};
  firstChild: unknown;
  innerHTML = '';
  focus() {}
  matches() { return false; }
  closest(selector: string) {
    return selector.includes('data-lexical-editor') && this.attrs.lexical ? this : null;
  }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
}
class Textarea extends ElementStub {
  value = '';
  setSelectionRange() {}
}
class Input extends Textarea {
  type = 'text';
  disabled = false;
  readOnly = false;
}

function page(hostname: string) {
  vi.stubGlobal('location', { hostname, pathname: '/document/d/doc' });
  vi.stubGlobal('HTMLElement', ElementStub);
  vi.stubGlobal('HTMLInputElement', Input);
  vi.stubGlobal('HTMLTextAreaElement', Textarea);
}
const field = (stub: ElementStub) => stub as unknown as HTMLElement;
afterEach(() => vi.unstubAllGlobals());

it.each(['mail.google.com', 'www.facebook.com'])('keeps a whole-field edit at %s out of protected DOM', hostname => {
  page(hostname);
  const el = new ElementStub();
  if (hostname.includes('facebook')) el.attrs.lexical = 'true';
  const after = { nodeType: 3, data: 'after' };
  const excluded = {
    nodeType: 1, tagName: 'SPAN', classList: { contains: (c: string) => c === 'gmail_signature' },
    getAttribute: (a: string) => a === 'data-lexical-decorator' ? 'true' : null,
    hasAttribute: () => false, nextSibling: after,
  };
  el.firstChild = { nodeType: 3, data: 'before', nextSibling: excluded };
  const { model } = readField(field(el));
  expect(model?.text).toBe('beforeafter');
  expect(model?.boundaries).toEqual([6]);
  expect(replaceRange(field(el), 0, model!.text.length, 'new text')).toBe(false);
});

it('routes native Gmail inputs through site exclusions and mandatory gates', () => {
  page('mail.google.com');
  const input = new Input();
  for (const name of ['subjectbox', 'body']) {
    input.attrs.name = name;
    expect(fieldFor(field(input))).toBe(name === 'body' ? input : null);
  }
  input.type = 'password';
  input.value = 'sensitive';
  expect(readField(field(input)).text).toBe('');
  expect(fieldFor(field(input))).toBeNull();
  input.type = 'text';
  input.readOnly = true;
  expect(fieldFor(field(input))).toBeNull();
  input.readOnly = false;
  input.disabled = true;
  expect(fieldFor(field(input))).toBeNull();
});

it('keeps reading a search box after it was checked on demand', () => {
  page('example.com');
  const input = new Input();
  input.type = 'search';
  input.value = 'I recieve teh package';
  expect(fieldFor(field(input))).toBeNull();
  forceCheckable(field(input));
  expect(fieldFor(field(input))).toBe(input);
  expect(readField(field(input)).text).toBe('I recieve teh package');
  input.type = 'password';
  expect(readField(field(input)).text).toBe('');
});

it('reads a Docs comment from its own editable DOM', () => {
  page('docs.google.com');
  const comment = new ElementStub();
  comment.firstChild = { nodeType: 3, data: 'Comment only' };
  expect(fieldFor(field(comment))).toBe(comment);
  expect(readField(field(comment)).text).toBe('Comment only');
});

it('stops at the failed multiline step and never pastes over a partial Lexical edit', () => {
  page('www.facebook.com');
  const el = new ElementStub();
  el.attrs.lexical = 'true';
  el.firstChild = { nodeType: 3, data: 'old' };
  const execCommand = vi.fn((cmd: string) => {
    if (cmd !== 'insertText') return false;
    el.innerHTML = 'first';
    return true;
  });
  vi.stubGlobal('document', { execCommand, createRange: () => ({ selectNodeContents() {} }) });
  vi.stubGlobal('getSelection', () => ({ addRange() {}, removeAllRanges() {} }));
  expect(replaceRange(field(el), 0, 3, 'first\nsecond')).toBe(false);
  expect(execCommand.mock.calls.map(([name]) => name)).toEqual(['insertText', 'insertParagraph']);
  execCommand.mockReturnValue(false);
  expect(insertAtSelection('first\nsecond', true)).toBe(false);
  expect(execCommand).toHaveBeenCalledTimes(3);
});

it('sends CKEditor the events it edits from, and reports whether it took them', () => {
  page('example.com');
  class Sent { constructor(readonly type: string, readonly init: Record<string, unknown> = {}) {} }
  class Clipboard { data: Record<string, string> = {}; setData(type: string, value: string) { this.data[type] = value; } }
  vi.stubGlobal('Event', Sent);
  vi.stubGlobal('InputEvent', Sent);
  vi.stubGlobal('ClipboardEvent', Sent);
  vi.stubGlobal('DataTransfer', Clipboard);
  vi.stubGlobal('StaticRange', class { constructor(readonly range: unknown) {} });
  const execCommand = vi.fn();
  vi.stubGlobal('document', { execCommand, dispatchEvent: () => true });
  const dispatchEvent = vi.fn((_: Sent) => false);
  const range = { collapsed: false };
  const anchorNode = { nodeType: 1, closest: () => ({ dispatchEvent }) };
  vi.stubGlobal('getSelection', () => ({ anchorNode, rangeCount: 1, getRangeAt: () => range }));

  expect(insertAtSelection('receive', true)).toBe(true);
  expect(insertAtSelection('', true)).toBe(true);
  range.collapsed = true;
  expect(insertAtSelection(',', true)).toBe(true);
  const [word, removal, caret] = dispatchEvent.mock.calls.map(([e]) => e);
  expect(word).toMatchObject({ type: 'beforeinput', init: { inputType: 'insertText', data: 'receive', targetRanges: [{ range }] } });
  expect(removal).toMatchObject({ type: 'beforeinput', init: { inputType: 'deleteContentBackward' } });
  expect(caret).toMatchObject({ type: 'paste', init: { clipboardData: { data: { 'text/plain': ',' } } } });

  dispatchEvent.mockReturnValue(true); // left alone: a read-only editor
  expect(insertAtSelection('receive', true)).toBe(false);
  expect(execCommand).not.toHaveBeenCalled();
});

it('verifies the full resulting text even if the command reported success', () => {
  page('example.com');
  const el = new Textarea();
  el.value = 'old';
  const session = { el: field(el), text: 'old', sync: () => { session.text = el.value; return true; } };
  vi.stubGlobal('document', { execCommand: () => { el.value = 'partial'; return true; } });
  expect(editField(session, 0, 3, 'replacement')).toBe(false);
});

it('bulk accepts single replacements, including deletions', () => {
  const suggestions = [[], [''], ['one'], ['one', 'two']].map(replacements => ({ category: 'correctness', replacements } as Suggestion));
  expect(autoFixable(suggestions)).toEqual(suggestions.slice(1, 3));
});

it.each(['direction', 'textAlign', 'wordSpacing', 'textTransform'])('invalidates stationary mirror geometry on a %s change', async prop => {
  const { mirrorStyleKey } = await import('../src/content/geometry');
  const style = { [prop]: 'before' };
  const previous = mirrorStyleKey(style as unknown as CSSStyleDeclaration);
  style[prop] = 'after';
  expect(mirrorStyleKey(style as unknown as CSSStyleDeclaration)).not.toBe(previous);
});

it('observes Docs label changes and releases its observers when the field changes', async () => {
  const { observeField } = await import('../src/content/observer');
  page('docs.google.com');
  const observed = vi.fn();
  const disconnect = vi.fn();
  let deliver!: MutationCallback;
  vi.stubGlobal('ShadowRoot', class {});
  vi.stubGlobal('window', { addEventListener() {}, setInterval });
  vi.stubGlobal('document', { addEventListener() {} });
  vi.stubGlobal('MutationObserver', class {
    constructor(fn: MutationCallback) { deliver = fn; }
    observe = observed;
    disconnect = disconnect;
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnect; });
  const el = new ElementStub();
  const sync = vi.fn(() => true);
  const changed = vi.fn();
  const stop = observeField(field(el), { sync } as unknown as import('../src/content/session').FieldSession, changed);
  try {
    expect(observed.mock.calls[0]![1].attributeFilter).toContain('aria-label');
    el.attrs['aria-label'] = 'new line';
    deliver([{ type: 'attributes', target: field(el), oldValue: 'old line', attributeName: 'aria-label' } as unknown as MutationRecord], {} as MutationObserver);
    expect(sync).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
  expect(disconnect).toHaveBeenCalledTimes(2);
});
