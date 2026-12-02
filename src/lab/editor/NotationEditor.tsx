/*
  The sculpture's steps as text. What you type is checked as you stop typing and, once it folds,
  swapped into the model: the buddy, the timeline and the forms all follow. The text is the exact
  fold notation the playback engine reads (docs/examples/crane.fold.txt shows the format).
*/

import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/components';
import type { SculptDef } from '../../ui/buddy/sculpt';
import { CodeEditor } from './CodeEditor';
import { compileNotation, formatNotation, stepAtLine, stepStarts } from './notation';

interface Props {
  sculpt: SculptDef;
  /** Throws when the steps cannot fold (the model is built to find out). */
  check: (next: SculptDef) => void;
  apply: (next: SculptDef) => void;
  sel: number;
  select: (k: number) => void;
  /** Move the caret to the start of this step. */
  jump: { step: number; id: number } | null;
}

export function NotationEditor({ sculpt, check, apply, sel, select, jump }: Props) {
  const [text, setText] = useState(() => formatNotation(sculpt) ?? '');
  const [error, setError] = useState<{ line: number | null; message: string } | null>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const applied = useRef(sculpt);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Text typed but not yet applied. */
  const pending = useRef<string | null>(null);
  // The timer fires later than the render that set it: it must call the newest check and apply, not the ones it saw.
  const latest = useRef({ check, apply });
  latest.current = { check, apply };

  // A change made elsewhere (the timeline, the forms, undo) rewrites the text.
  useEffect(() => {
    if (sculpt === applied.current) return;
    applied.current = sculpt;
    clearTimeout(timer.current);
    pending.current = null;
    setText(formatNotation(sculpt) ?? '');
    setError(null);
  }, [sculpt]);
  // Leaving (another model, or closing Edit) keeps what was typed: a valid edit is applied, not dropped.
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (pending.current !== null) run(pending.current);
  }, []);

  const run = (source: string) => {
    pending.current = null;
    try {
      const next = compileNotation(source, applied.current);
      latest.current.check(next);
      setError(null);
      applied.current = next;
      latest.current.apply(next);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const line = /^Line (\d+):/.exec(message)?.[1];
      setError({ line: line ? Number(line) : null, message: message.replace(/^sculpt: |^draft: /, '') });
    }
  };

  const starts = stepStarts(text);
  const active = starts[sel] !== undefined ? stepAtLine(text, starts[sel]!) : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
    setTimeout(() => setCopied(null), 2400);
  };

  return (
    <div class="nt" data-testid="notation">
      <div class="nt-head">
        <span class={`nt-status ${error ? 'bad' : 'ok'}`} role="status" data-testid="notation-status">
          {error ? (error.line ? `Line ${error.line}: ${error.message.replace(/^Line \d+: /, '')}` : error.message) : 'Applied: the buddy is folding this text.'}
        </span>
        <Button size="sm" onClick={copy} data-testid="copy-notation">{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : 'Copy notation'}</Button>
      </div>
      <CodeEditor
        label="Fold notation"
        value={text}
        errorLine={error?.line}
        active={active}
        jump={jump && starts[jump.step] !== undefined ? { line: starts[jump.step]!, id: jump.id } : null}
        onCaretLine={(line) => {
          const at = stepAtLine(text, line);
          if (at && at.index !== sel) select(at.index);
        }}
        onChange={(next) => {
          setText(next);
          clearTimeout(timer.current);
          pending.current = next;
          timer.current = setTimeout(() => run(next), 300);
        }}
      />
      <p class="lab-sub">
        <code>step "note" ease=out bounce=0.5</code>, then <code>fold A:C -180 move B,D above panel</code> and <code>view rx=-6 y=1.2</code> lines. Ease is settle, linear, in, out, inOut, pop or <code>bezier(x1,y1,x2,y2)</code>.
      </p>
    </div>
  );
}
