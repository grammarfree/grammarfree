/*
  The browser keeps each fix of a Fix all as its own undo step and has no way to merge them. So the text is
  noted after every fix, and when one press of undo (or redo) takes back the first, the rest follow.

  Each further step is the browser's newest, whatever that is, so this only holds while nothing has gone on
  the history since. The history is the document's, not the field's: any other input in the document forgets
  the Fix all, as does anything unexpected, and undo is then one press per fix. Extra presses lose nothing;
  a step too many can. Editors with an undo of their own (CKEditor, Lexical) never send these events.
*/

type Heard = { type: string; kind: string; here: boolean; text: string };

/** The document's last Fix all, while one press may still take it back. */
let last: OneUndo | null = null;

export class OneUndo {
  /** The text before the first fix, and after each one that went in as expected. */
  private readonly texts: string[];
  private readonly listening = new AbortController();
  /** What the page hears while a step of ours runs. */
  private ours: Heard[] | null = null;
  /** The press the browser is about to act on. */
  private press: Heard | null = null;
  /** The only press that may be followed: undo after the fixes, redo before them. */
  private next = 'historyUndo';

  /** `focused` says whether the person is in `el`, which also means it is still on the page. */
  constructor(private readonly el: HTMLElement, private readonly read: () => string, private readonly focused: () => boolean) {
    last?.forget();
    last = this;
    this.texts = [read()];
    const options = { capture: true, signal: this.listening.signal };
    for (const type of ['beforeinput', 'input', 'compositionstart']) el.ownerDocument.defaultView!.addEventListener(type, this.hear, options);
  }

  /** Make one edit, which should leave the field reading `want`. Only one the browser made, and nothing else with it, counts. */
  step<T>(want: string, edit: () => T): T {
    if (this.read() !== this.texts.at(-1)) this.forget();
    const [made, heard] = this.during(edit);
    const now = this.read();
    if (heard.length === 1 && heard[0]!.here && now === want) this.texts.push(now);
    else if (heard.length || now !== this.texts.at(-1)) this.forget();
    return made;
  }

  /** No more edits. One fix is one step already. */
  done() {
    if (this.texts.length < 3) this.forget();
  }

  private forget() {
    this.listening.abort();
    if (last === this) last = null;
  }

  private during<T>(run: () => T): [T, Heard[]] {
    const heard: Heard[] = (this.ours = []);
    try {
      return [run(), heard];
    } finally {
      this.ours = null;
    }
  }

  private readonly hear = (e: Event) => {
    // A script's own events put nothing on the history. If it changed the text, that shows in `read`.
    if (!e.isTrusted) return;
    const kind = (e as InputEvent).inputType ?? '';
    const here = e.composedPath().includes(this.el);
    const now = () => ({ type: e.type, kind, here, text: this.read() });
    if (this.ours) return void this.ours.push(now());
    if (!here || kind !== this.next) return this.forget();
    if (e.type === 'beforeinput') return void (this.press = now());
    const path = kind === 'historyUndo' ? [...this.texts].reverse() : this.texts;
    const from = this.press;
    this.press = null;
    if (from?.text !== path[0] || this.read() !== path[1]) return this.forget();
    this.next = kind === 'historyUndo' ? 'historyRedo' : 'historyUndo';
    // Not while the browser is still in the middle of its own step.
    setTimeout(() => this.follow(path, kind));
  };

  /** The browser has gone from the first text of `path` to the second. Go on to the last. */
  private follow(path: string[], kind: string) {
    const [on, back] = kind === 'historyUndo' ? ['undo', 'redo'] as const : ['redo', 'undo'] as const;
    for (let i = 1; i < path.length; i++) {
      // The page hears every step, and may have moved the focus, changed the text or put some elsewhere.
      if (last !== this || !this.focused() || this.read() !== path[i]) return this.forget();
      if (i === path.length - 1) return;
      const [, heard] = this.during(() => this.el.ownerDocument.execCommand(on));
      const [step] = heard;
      if (step && heard.length === 1) {
        if (step.here && step.text === path[i + 1]) continue;
        // Not one of the fixes. Put it back, unless the page has answered it with a change of its own.
        if (this.read() === step.text) this.during(() => this.el.ownerDocument.execCommand(back));
      }
      return this.forget();
    }
  }
}
