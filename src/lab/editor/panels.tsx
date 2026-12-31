/*
  The editor's panels, one component each, drawn from the state in useEditor: the fold notation, the
  selected step's markup and motion (the inspector), the model's view and paper, the TypeScript, the
  sheet to drag creases and vertices on, and the timeline. Workspace.tsx places them in the docks.
*/

import { useRef } from 'preact/hooks';
import { crease, ease, EASE } from '../../ui/buddy/motion';
import { groupStretch, type PoseDef } from '../../ui/buddy/origami';
import { Button } from '../../ui/components';
import { creaseGroups, foldNotes } from '../playback';
import { CodeEditor } from './CodeEditor';
import { CreaseForm, CreaseSheet } from './CreaseEditor';
import { Check, Num, Row } from './fields';
import { replaceLines, sliceLines, stepAtLine, stepStarts, stepText } from './notation';
import { SculptEditor } from './SculptEditor';
import { MotionInspector, sculptRows, TimelineView, type TimelineRow } from './Timeline';
import type { EditorState } from './useEditor';

const Empty = ({ children }: { children: string }) => <p class="panel-empty">{children}</p>;

export function NotationPanel({ ed }: { ed: EditorState }) {
  const { doc } = ed;
  if (!ed.isSculpt) return <Empty>Fold notation is for sculptures. Edit this model's creases in the Sheet panel and the Inspector.</Empty>;
  if (!ed.writable) return <Empty>This model has no fold notation: its steps use shapes that text cannot describe yet. Edit it in the Sheet panel.</Empty>;
  const starts = stepStarts(doc.text);
  const active = starts[ed.k] !== undefined ? stepAtLine(doc.text, starts[ed.k]!) : null;
  const err = doc.error;
  return (
    <div class="nt" data-testid="notation">
      <div class="nt-head">
        <span class={`nt-status ${err ? 'bad' : 'ok'}`} role="status" data-testid="notation-status">
          {err ? (err.line ? `Line ${err.line}: ${err.message}` : err.message) : 'Applied: the buddy is folding this text.'}
        </span>
        <Button size="sm" onClick={ed.copyNotation} data-testid="copy-notation">Copy notation</Button>
      </div>
      <CodeEditor
        label="Fold notation"
        value={doc.text}
        errorLine={err?.line}
        active={active}
        jump={ed.jump && starts[ed.jump.step] !== undefined ? { line: starts[ed.jump.step]!, id: ed.jump.id } : null}
        onCaretLine={(line) => {
          const at = stepAtLine(doc.text, line);
          if (at && at.index !== ed.k) ed.select(at.index);
        }}
        onChange={doc.edit}
      />
    </div>
  );
}

export function TypeScriptPanel({ ed }: { ed: EditorState }) {
  return (
    <div class="ts">
      <div class="nt-head">
        <span class="nt-status ok">Paste into models.ts or the model's own file.</span>
        <Button size="sm" variant="primary" onClick={ed.copyTypeScript} data-testid="copy-ts">Copy as TypeScript</Button>
      </div>
      <textarea class="ed-code ts-out" readOnly aria-label="TypeScript for this model" data-testid="ts-out" value={ed.ts} onFocus={(e) => (e.currentTarget as HTMLTextAreaElement).select()} />
    </div>
  );
}

/** The lines of the selected step that the markup field has written, held while its header may be broken. */
interface Held {
  k: number;
  full: string;
  from: number;
  len: number;
}

/** What is selected: the step's own markup, with highlighting, and its motion. */
export function InspectorPanel({ ed }: { ed: EditorState }) {
  // Typing over the `step` line makes the text momentarily unparseable as that step; the field keeps
  // its own lines until the document changes some other way, so further typing repairs the same step.
  const held = useRef<Held | null>(null);
  if (!ed.isSculpt) return <CreaseForm def={ed.def} set={ed.change} sel={ed.k} setSel={ed.select} />;
  const { step, built, doc } = ed;
  if (!step || !built) return <Empty>Select a step in the timeline or the notation to inspect it.</Empty>;
  const keep = held.current && held.current.k === ed.k && held.current.full === doc.text ? held.current : null;
  const first = keep ? keep.from : ed.writable ? (stepStarts(doc.text)[ed.k] ?? 1) : 1;
  const text = keep ? sliceLines(doc.text, keep.from, keep.len) : ed.writable ? stepText(doc.text, ed.k) : null;
  const errLine = doc.error?.line;
  const rel = errLine && text !== null && errLine >= first && errLine < first + text.split('\n').length ? errLine - first + 1 : null;
  const write = (next: string) => {
    if (text === null) return;
    const full = replaceLines(doc.text, first, text.split('\n').length, next);
    held.current = { k: ed.k, full, from: first, len: next.split('\n').length };
    doc.edit(full);
  };
  return (
    <div class="insp" data-testid="inspector">
      <header class="insp-head">
        <span class="ed-n">{ed.k + 1}</span>
        <strong class="insp-note">{step.note}</strong>
        <span class="ed-badge">{step.ops.length} {step.ops.length === 1 ? 'op' : 'ops'}</span>
      </header>
      {text !== null && (
        <>
          <h3 class="insp-h">Markup</h3>
          <CodeEditor label={`Markup for step ${ed.k + 1}`} value={text} firstLine={first} errorLine={rel} onChange={write} />
          {doc.error && rel === null && <p class="ed-error" role="alert">{doc.error.line ? `Line ${doc.error.line}: ` : ''}{doc.error.message}</p>}
        </>
      )}
      <h3 class="insp-h">Motion</h3>
      <MotionInspector built={built} step={step} k={ed.k} edit={(patch, fresh) => ed.editStep(ed.k, patch, fresh)} />
    </div>
  );
}

export function ModelPanel({ ed }: { ed: EditorState }) {
  const { def, change } = ed;
  const view = def.view;
  const setView = (patch: Partial<typeof view>) => change({ ...def, view: { ...view, ...patch } }, false);
  return (
    <div class="ed-form model-form">
      <Row label="View">
        <div class="ed-views">
          {(['rx', 'ry', 'rz', 'pre', 'x', 'y', 's'] as const).map((k) => (
            <label key={k} class="ed-pair">
              <span>{k}</span>
              <Num label={`View ${k}`} step={k === 's' ? 0.05 : 1} value={view[k] ?? 0} onChange={(v) => setView({ [k]: v })} />
            </label>
          ))}
        </div>
      </Row>
      <Row label="Paper">
        <label class="ed-pair"><span>pad</span><Num label="Pad" min={0} max={1} value={def.pad} onChange={(pad) => change({ ...def, pad }, false)} /></label>
        <label class="ed-pair"><span>pace</span><Num label="Seconds per fold" min={0.05} max={3} value={def.pace ?? 0.32} onChange={(pace) => change({ ...def, pace }, false)} /></label>
        <Check label="Faceless" checked={!!def.faceless} onChange={(faceless) => change({ ...def, faceless: faceless || undefined })} />
      </Row>
    </div>
  );
}

/** The paper to edit by eye: a creases model's lines, or a sculpture's vertices with its steps and ops. */
export function SheetPanel({ ed }: { ed: EditorState }) {
  const edit = { def: ed.def, set: ed.change, sel: ed.k, setSel: ed.select };
  return (
    <div class="sheet" data-testid="sheet">
      <div class="nt-head">
        <div class="lab-row">
          <Button size="sm" disabled={!ed.canUndo} onClick={ed.undo}>Undo</Button>
          <Button size="sm" disabled={!ed.canRedo} onClick={ed.redo}>Redo</Button>
        </div>
        <Button size="sm" variant="primary" onClick={ed.copyTypeScript} data-testid="sheet-copy-ts">Copy as TypeScript</Button>
      </div>
      {ed.isSculpt ? <SculptEditor {...edit} /> : <CreaseSheet {...edit} />}
      {ed.error && <p class="ed-error" role="alert">This does not fold: {ed.error}. The buddy keeps the last version that did.</p>}
    </div>
  );
}

/** A straight-crease model's folds as timeline rows: every crease of a fold turns at once. */
function creaseRows(def: PoseDef, stretch: readonly number[]): TimelineRow[] {
  const notes = foldNotes(def);
  return creaseGroups(def).map((group, g) => {
    const first = def.creases[group[0]!]!;
    const curve = first.roll !== undefined ? (t: number) => ease(EASE.curl, t) : Math.abs(first.angle) >= 179.5 ? crease : (t: number) => ease(EASE.fold, t);
    return { note: notes[g]!, span: stretch[g] ?? 1, curve, beats: group.map(() => ({ from: 0, to: 1 })), ease: first.roll !== undefined ? 'curl' : 'fold' };
  });
}

export function TimelinePanel({ ed, fold, setFold }: { ed: EditorState; fold: number; setFold: (t: number) => void }) {
  if (ed.isSculpt) {
    if (!ed.built) return <Empty>This draft does not fold yet, so it has no timeline.</Empty>;
    return <TimelineView rows={sculptRows(ed.built, ed.def.sculpt!.steps)} sel={ed.k} onSelect={(i, reveal) => (reveal ? ed.reveal(i) : ed.select(i))} fold={fold} setFold={setFold} />;
  }
  const groups = creaseGroups(ed.def);
  if (!groups.length) return <Empty>No folds yet. Add a crease in the inspector.</Empty>;
  return <TimelineView rows={creaseRows(ed.def, groupStretch(ed.name))} sel={groups.findIndex((g) => g.includes(ed.k))} onSelect={(g) => ed.select(groups[g]![0]!)} fold={fold} setFold={setFold} />;
}
