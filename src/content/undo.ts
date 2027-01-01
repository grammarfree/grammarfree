/*
  The browser keeps each fix as its own undo step and has no way to merge them. So Fix all
  notes the field's text between its steps, and when one press of undo (or redo) takes
  back the first of them, the rest follow. Editors with an undo of their own (CKEditor,
  Lexical) never send these events, and keep one step per fix.
*/

/** Per field, newest first: the text before a Fix all and after each of its fixes. */
const groups = new WeakMap<HTMLElement, string[][]>();

/** Have one undo, and one redo, cover every step between the first and last of `texts`. */
export function undoAsOne(el: HTMLElement, read: () => string, texts: string[]) {
  if (texts.length < 3) return; // one fix is one step already
  let list = groups.get(el);
  if (!list) groups.set(el, (list = watch(el, read)));
  list.unshift(texts);
}

function watch(el: HTMLElement, read: () => string): string[][] {
  const list: string[][] = [];
  /** The text before the user's undo or redo. Ours, through execCommand, send no `beforeinput`. */
  let before: string | null = null;
  const historic = (e: Event) => {
    const type = (e as InputEvent).inputType;
    return e.isTrusted && (type === 'historyUndo' || type === 'historyRedo') ? type : null;
  };
  el.addEventListener('beforeinput', (e) => {
    if (historic(e)) before = read();
  }, true);
  el.addEventListener('input', (e) => {
    const type = historic(e);
    const from = before;
    before = null;
    if (!type || from === null) return;
    const undo = type === 'historyUndo';
    const now = read();
    if (now === from) return;
    // Undo is judged by where it lands: text typed straight after Fix all is part of its last step.
    const texts = list.find((t) => (undo ? now === t.at(-2) : from === t[0] && now === t[1]));
    // Not while the browser is still in the middle of its own undo.
    if (texts) setTimeout(() => {
      // Redo has to end on what undo took away, typing included.
      if (follow(el.ownerDocument, read, undo ? texts.slice(0, -1).reverse() : texts.slice(1), undo) && undo) texts[texts.length - 1] = from;
    });
  }, true);
  return list;
}

/** Undo or redo along `path`, which starts at the current text. A step that lands anywhere else is put back. */
function follow(doc: Document, read: () => string, path: string[], undo: boolean): boolean {
  const [step, back] = undo ? ['undo', 'redo'] : ['redo', 'undo'];
  for (let i = 1; i < path.length; i++) {
    if (read() !== path[i - 1] || !doc.execCommand(step!)) return false;
    if (read() !== path[i]) {
      doc.execCommand(back!);
      return false;
    }
  }
  return true;
}
