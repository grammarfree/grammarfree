/*
  A small code editor for fold notation: a textarea that carries the caret and the typing,
  with the highlighted text drawn behind it. Line numbers, the lines of the selected step,
  and the line an error is on are marked. No dependencies.
*/

import { useEffect, useMemo, useRef } from 'preact/hooks';
import { tokenizeLine } from './notation';

interface Props {
  value: string;
  onChange: (text: string) => void;
  label: string;
  /** The number shown on the first line (1, or where a slice of a longer text begins). `errorLine`, `active` and `jump` count from this editor's own first line. */
  firstLine?: number;
  /** 1-based line to mark as the error. */
  errorLine?: number | null;
  /** 1-based inclusive lines of the selected step. */
  active?: { from: number; to: number } | null;
  /** The caret moved to this 1-based line. */
  onCaretLine?: (line: number) => void;
  /** Move the caret to the start of `line` and focus; a new `id` repeats the request. */
  jump?: { line: number; id: number } | null;
}

const LINE_H = 20;

export function CodeEditor({ value, onChange, label, firstLine = 1, errorLine, active, onCaretLine, jump }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const lines = useMemo(() => value.split('\n'), [value]);
  const tokens = useMemo(() => lines.map(tokenizeLine), [lines]);
  const lastLine = useRef(0);

  const lineOf = (pos: number) => value.slice(0, pos).split('\n').length;
  const reveal = (line: number) => {
    const c = box.current;
    if (!c) return;
    const top = (line - 1) * LINE_H + 8;
    if (top < c.scrollTop) c.scrollTop = Math.max(0, top - LINE_H);
    else if (top + LINE_H > c.scrollTop + c.clientHeight) c.scrollTop = top + LINE_H * 2 - c.clientHeight;
  };
  const caret = () => {
    const a = area.current;
    if (!a) return;
    const line = lineOf(a.selectionStart);
    reveal(line);
    if (line !== lastLine.current) {
      lastLine.current = line;
      onCaretLine?.(line);
    }
  };

  useEffect(() => {
    if (!jump || !area.current) return;
    const at = lines.slice(0, jump.line - 1).reduce((n, l) => n + l.length + 1, 0);
    const end = at + (lines[jump.line - 1]?.length ?? 0);
    lastLine.current = jump.line;
    area.current.focus({ preventScroll: true });
    area.current.setSelectionRange(end, end);
    reveal(jump.line);
  }, [jump?.id]);

  return (
    <div class="ed-cm" ref={box}>
      <div class="ed-cm-body" style={{ height: `${lines.length * LINE_H + 16}px` }}>
        <pre class="ed-cm-pre" aria-hidden="true">
          {tokens.map((line, i) => {
            const n = i + 1;
            const on = !!active && n >= active.from && n <= active.to;
            return (
              <div key={i} class="ed-cm-line" data-active={on || undefined} data-error={n === errorLine || undefined}>
                <span class="ed-cm-n">{firstLine - 1 + n}</span>
                {line.map((t, j) => (t.kind === 'space' ? t.text : <span key={j} class={`tk-${t.kind}`}>{t.text}</span>))}
                {'\n'}
              </div>
            );
          })}
        </pre>
        <textarea
          ref={area}
          class="ed-cm-input"
          aria-label={label}
          spellcheck={false}
          autocapitalize="off"
          autocomplete="off"
          wrap="off"
          value={value}
          onInput={(e) => {
            onChange(e.currentTarget.value);
            requestAnimationFrame(caret);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              const a = e.currentTarget;
              const next = `${value.slice(0, a.selectionStart)}  ${value.slice(a.selectionEnd)}`;
              const pos = a.selectionStart + 2;
              onChange(next);
              requestAnimationFrame(() => a.setSelectionRange(pos, pos));
            }
          }}
          onKeyUp={caret}
          onClick={caret}
          onSelect={caret}
        />
      </div>
    </div>
  );
}
