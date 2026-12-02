/*
  The fold notation as one document shared by every panel that shows it (the notation panel and the
  selected step in the inspector). What is typed is checked as you stop typing and, once it folds,
  swapped into the model. The document lives with the editor, not with a panel, so hiding a panel
  never drops a pending edit.
*/

import { useEffect, useRef, useState } from 'preact/hooks';
import type { SculptDef } from '../../ui/buddy/sculpt';
import { compileNotation, formatNotation } from './notation';

export interface NotationError {
  line: number | null;
  message: string;
}

export interface NotationDoc {
  text: string;
  error: NotationError | null;
  /** Typing: shown at once, applied after a short pause. */
  edit: (next: string) => void;
  /** A whole new text (an opened file): applied at once. */
  replace: (next: string) => void;
}

export const APPLY_DELAY = 300;

export function useNotationDoc(sculpt: SculptDef | undefined, check: (next: SculptDef) => void, apply: (next: SculptDef) => void): NotationDoc {
  const [text, setText] = useState(() => (sculpt ? formatNotation(sculpt) : null) ?? '');
  const [error, setError] = useState<NotationError | null>(null);
  const applied = useRef(sculpt);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Text typed but not yet applied. */
  const pending = useRef<string | null>(null);
  // The timer fires later than the render that set it: it must call the newest check and apply, not the ones it saw.
  const latest = useRef({ check, apply });
  latest.current = { check, apply };

  const run = (source: string) => {
    pending.current = null;
    if (!applied.current) return;
    try {
      const next = compileNotation(source, applied.current);
      latest.current.check(next);
      setError(null);
      applied.current = next;
      latest.current.apply(next);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const line = /^Line (\d+):/.exec(message)?.[1];
      setError({ line: line ? Number(line) : null, message: message.replace(/^sculpt: |^draft: /, '').replace(/^Line \d+: /, '') });
    }
  };

  // A change made elsewhere (the timeline, the forms, undo) rewrites the text.
  useEffect(() => {
    if (sculpt === applied.current) return;
    applied.current = sculpt;
    clearTimeout(timer.current);
    pending.current = null;
    setText((sculpt ? formatNotation(sculpt) : null) ?? '');
    setError(null);
  }, [sculpt]);
  // Leaving (another model, or closing Edit) keeps what was typed: a valid edit is applied, not dropped.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (pending.current !== null) run(pending.current);
    },
    [],
  );

  return {
    text,
    error,
    edit(next) {
      setText(next);
      clearTimeout(timer.current);
      pending.current = next;
      timer.current = setTimeout(() => run(next), APPLY_DELAY);
    },
    replace(next) {
      setText(next);
      clearTimeout(timer.current);
      run(next);
    },
  };
}
