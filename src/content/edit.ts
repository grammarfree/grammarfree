import { pointAt, type TextModel } from './text';

/** Insert text over the current selection the way typing would, so undo and frameworks keep working. */
export function insertAtSelection(text: string, rich: boolean) {
  if (!text) return document.execCommand('delete');
  if (!rich || !text.includes('\n')) return document.execCommand('insertText', false, text);
  // Rich editors treat a raw newline inconsistently; insert paragraphs instead.
  for (const [i, line] of text.split('\n').entries()) {
    if (i && !document.execCommand('insertParagraph')) return false;
    if (line && !document.execCommand('insertText', false, line)) return false;
  }
  return true;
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
