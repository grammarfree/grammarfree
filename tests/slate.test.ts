// Slate draws the page after our event returns: what editField does meanwhile, on stubs. The editor itself
// is tried in `pnpm test:ext` (scripts/test-ext-editors.mjs).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { editField, editPending } from '../src/content/geometry';

class ElementStub {
  isConnected = true;
  nodeType = 1;
  isContentEditable = true;
  firstChild: { nodeType: number; data: string; nextSibling: null };
  taken: { inputType: string; data?: string }[] = [];
  takes = true;
  constructor(text: string) {
    this.firstChild = { nodeType: 3, data: text, nextSibling: null };
  }
  focus() {}
  matches() { return false; }
  getAttribute() { return null; }
  hasAttribute(name: string) { return name === 'data-slate-editor'; }
  closest(selector: string) { return selector.startsWith('[contenteditable') ? this : null; }
  dispatchEvent(e: { inputType: string; data?: string }) {
    this.taken.push(e);
    return !this.takes; // false: the editor cancelled it, so took it
  }
}

/** Show `text` on the page, as the editor's redraw does. */
let redraw: (text: string) => void;
let el: ElementStub;
const session = { el: null as unknown as HTMLElement, text: '', sync: () => { session.text = el.firstChild.data; return true; } };
const execCommand = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  el = new ElementStub('a recieve b');
  session.el = el as unknown as HTMLElement;
  session.sync();
  let changed = () => {};
  redraw = (text) => { el.firstChild.data = text; changed(); };
  vi.stubGlobal('MutationObserver', class {
    constructor(private fn: () => void) {}
    observe() { changed = this.fn; }
    disconnect() { changed = () => {}; }
  });
  vi.stubGlobal('location', { hostname: 'example.com', pathname: '/' });
  vi.stubGlobal('HTMLElement', ElementStub);
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLTextAreaElement', class {});
  vi.stubGlobal('InputEvent', class { constructor(_: string, init: object) { Object.assign(this, init); } });
  vi.stubGlobal('StaticRange', class {});
  vi.stubGlobal('Event', class {});
  vi.stubGlobal('document', { execCommand, dispatchEvent: () => true, createRange: () => ({ selectNodeContents() {}, setStart() {}, setEnd() {}, intersectsNode: () => false }) });
  vi.stubGlobal('getSelection', () => ({ anchorNode: el, addRange() {}, removeAllRanges() {}, getRangeAt: () => ({}) }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const edit = () => editField(session, 2, 9, 'receive');

it('waits for the redraw, and makes no second change meanwhile', async () => {
  const done = edit();
  expect(done).toBeInstanceOf(Promise);
  expect(editPending(session.el)).toBe(true);
  expect(edit()).toBe(false);
  redraw('a receive b');
  await expect(done).resolves.toBe(true);
  expect(session.text).toBe('a receive b');
  expect(editPending(session.el)).toBe(false);
  expect(el.taken).toMatchObject([{ inputType: 'insertReplacementText', data: 'receive' }]);
  expect(execCommand).not.toHaveBeenCalled();
});

it('sends a removal as the kind Slate deletes at the target range', () => {
  void editField(session, 2, 10, '');
  expect(el.taken).toMatchObject([{ inputType: 'deleteByCut' }]);
});

it('gives up after a second on an editor that took the edit and shows something else, writing nothing', async () => {
  const done = edit();
  redraw('a recieve b, typed');
  await vi.advanceTimersByTimeAsync(1000);
  await expect(done).resolves.toBe(false);
  expect(el.firstChild.data).toBe('a recieve b, typed');
  expect(el.taken).toHaveLength(1);
  expect(execCommand).not.toHaveBeenCalled();
});

it('reports a field that went away as not changed', async () => {
  const done = edit();
  el.isConnected = false;
  await vi.advanceTimersByTimeAsync(1000);
  await expect(done).resolves.toBe(false);
  expect(editPending(session.el)).toBe(false);
});

it('fails at once, with no other way of writing tried, when Slate leaves the event alone', () => {
  el.takes = false;
  expect(edit()).toBe(false);
  expect(execCommand).not.toHaveBeenCalled();
});

it('takes an empty paragraph\'s invisible mark for nothing', async () => {
  const done = edit();
  redraw('a receive\uFEFF b');
  await expect(done).resolves.toBe(true);
});
