import { pointAt, type TextModel } from './text';

/** Insert text over the current selection the way typing would, so undo and frameworks keep working. */
export function insertAtSelection(text: string, rich: boolean) {
  const at = rich ? selectionElement() : null;
  const ck = at?.closest<HTMLElement>('.ck-editor__editable');
  if (ck) return insertInCkEditor(ck, text);
  const slate = at && slateEditor(at);
  if (slate) return insertInSlate(slate, text);
  if (!text) return document.execCommand('delete');
  if (!rich || !text.includes('\n')) return document.execCommand('insertText', false, text);
  // Rich editors treat a raw newline inconsistently; insert paragraphs instead.
  for (const [i, line] of text.split('\n').entries()) {
    if (i && !document.execCommand('insertParagraph')) return false;
    if (line && !document.execCommand('insertText', false, line)) return false;
  }
  return true;
}

/** The element the selection starts in, if any. */
function selectionElement(): Element | null {
  const node = getSelection()?.anchorNode;
  return (node?.nodeType === 1 ? (node as Element) : node?.parentElement) ?? null;
}

/**
 * The Slate editor `el` is being typed into, if any. slate-react (and so Plate) marks its editable. An editable
 * of the page's own inside one (in a void block) is not Slate's, so only the nearest editable counts.
 */
export function slateEditor(el: Element): HTMLElement | null {
  const host = el.closest?.<HTMLElement>('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  return host?.hasAttribute('data-slate-editor') ? host : null;
}

/**
 * Slate edits its own model on `beforeinput` and draws the page from it, after the event has returned
 * (editField waits for that). Cancelled means it took the edit; there is no other way in, so never fall back.
 * The kinds are ones it applies itself, at the target range: it leaves a typed letter to the browser, and
 * a plain deletion ignores the range.
 */
function insertInSlate(el: HTMLElement, text: string): boolean {
  const range = getSelection()!.getRangeAt(0);
  const init: InputEventInit = { bubbles: true, cancelable: true, composed: true, targetRanges: [new StaticRange(range)] };
  init.inputType = text ? 'insertReplacementText' : 'deleteByCut';
  if (text.includes('\n')) {
    // As pasted text, which it splits into paragraphs.
    init.dataTransfer = new DataTransfer();
    init.dataTransfer.setData('text/plain', text);
  } else if (text) init.data = text;
  return !el.dispatchEvent(new InputEvent('beforeinput', init));
}

/**
 * CKEditor 5 edits its own model on `beforeinput` and puts back any other DOM change.
 * execCommand sends no `beforeinput`, so send what typing or pasting would. Cancelled means it took the edit.
 */
function insertInCkEditor(el: HTMLElement, text: string): boolean {
  // Let it see the new selection first, so the fix is its own undo step.
  document.dispatchEvent(new Event('selectionchange'));
  const range = getSelection()!.getRangeAt(0);
  const init = { bubbles: true, cancelable: true, composed: true };
  const lines = text.split('\n');
  if (text && (range.collapsed || lines.length > 1)) {
    // It applies typing at a bare caret late, and several lines as several steps; a paste is one step, at once.
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    if (lines.length > 1) {
      const html = document.createElement('div');
      for (const line of lines) html.appendChild(document.createElement('p')).textContent = line;
      clipboardData.setData('text/html', html.innerHTML);
    }
    return !el.dispatchEvent(new ClipboardEvent('paste', { ...init, clipboardData }));
  }
  const inputType = text ? 'insertText' : 'deleteContentBackward';
  return !el.dispatchEvent(new InputEvent('beforeinput', { ...init, inputType, data: text || null, targetRanges: [new StaticRange(range)] }));
}

export function editableRange(model: TextModel, start: number, end: number): Range | null {
  if (start < 0 || end < start || end > model.text.length || model.boundaries?.some(at => start < at && at < end)) return null;
  const a = pointAt(model, start);
  const b = start === end ? a : pointAt(model, end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return model.excluded?.some(el => r.intersectsNode(el)) ? null : r;
}

/** Select [start, end) of a rich field's text. */
export function selectRange(model: TextModel, start: number, end: number, el: HTMLElement): boolean {
  let range: Range | null;
  if (!model.boundaries?.length && start === 0 && end === model.text.length) {
    range = document.createRange();
    range.selectNodeContents(el);
  } else {
    range = editableRange(model, start, end);
  }
  if (!range) return false;
  const sel = getSelection();
  if (!sel) return false;
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}
