/*
  The lab as an application: the menu bar, the toolbar, the docked panels and the status bar,
  built from the lab's state (BuddyLab.tsx) and, while a model is being edited, the editor's
  (editor/useEditor.ts). Nothing here scrolls the page; the View menu shows and hides each panel.
*/

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Liveliness } from '../ui/buddy/character';
import type { LabPoseName as PoseName } from './models';
import { BUDDY_COLORS, PAPERS, type BuddyColor } from '../ui/buddy/palette';
import { Buddy, type Mood } from '../ui/Buddy';
import { Button, Segmented } from '../ui/components';
import { FormsPanel, InspectorPanel, ModelPanel, NotationPanel, TimelinePanel, TypeScriptPanel } from './editor/panels';
import type { EditorState } from './editor/useEditor';
import { MatrixPanel, ModelsPanel, MoodsPanel, SequencePanel, SizesPanel } from './Gallery';
import { MOODS, MOTION, POSE_LABEL, POSES } from './params';
import { defaultLayout, focusPreview, toggle, type PanelId } from './shell/layout';
import { buildMenus, type EditorActions } from './shell/menus';
import { Shell, type PanelView } from './shell/Shell';
import { useLayout } from './shell/useLayout';

/** The lab's own state and actions, owned by BuddyLab. */
export interface Lab {
  mood: Mood;
  setMood: (m: Mood) => void;
  pose: PoseName | 'auto';
  choosePose: (p: PoseName | 'auto') => void;
  paper: BuddyColor;
  setPaper: (c: BuddyColor) => void;
  motion: Liveliness;
  setMotion: (m: Liveliness) => void;
  count: number;
  setCount: (update: (n: number) => number) => void;
  place: string;
  togglePlace: () => void;
  cycling: boolean;
  toggleCycle: () => void;
  /** How far through the held model's folds, or null while the buddy folds itself. */
  fold: number | null;
  scrub: (t: number) => void;
  playing: boolean;
  togglePlay: () => void;
  restart: () => void;
  stepBy: (d: number) => void;
  letItFold: () => void;
  edit: boolean;
  setEdit: (on: boolean) => void;
  rev: number;
  pinned: PoseName | null;
  groups: number;
  done: number;
  heading: PoseName;
  models: { value: string; label: string }[];
}

const OFFERED_BROWSE: PanelId[] = ['preview', 'sequence', 'moods', 'models', 'matrix', 'sizes'];
const OFFERED_EDIT: PanelId[] = [...OFFERED_BROWSE, 'notation', 'typescript', 'inspector', 'model', 'forms', 'timeline'];

/** True while a keypress belongs to a control or a text field rather than to the lab's shortcuts. */
function ownsKey(t: EventTarget | null): boolean {
  return t instanceof Element && !!t.closest('input, textarea, select, button, a, [role=slider], [role=separator], [role=tab], [contenteditable=true]');
}

/** The buddy, drawn as large as its dock allows. */
function PreviewPanel({ lab, ed }: { lab: Lab; ed: EditorState | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(216);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setSize(Math.max(96, Math.min(520, Math.floor((Math.min(el.clientWidth, el.clientHeight) - 32) / 8) * 8)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div class="pv">
      <div class="pv-stage" ref={box} data-testid="stage">
        <Buddy mood={lab.mood} pose={lab.pinned} scrub={lab.pinned ? (lab.edit && lab.fold === null ? 1 : lab.fold) : null} rev={lab.rev} size={size} count={lab.count} place={lab.place} react />
      </div>
      <div class="pv-bar">
        <p class="lab-now" aria-live="polite">
          <strong>{MOODS.find((m) => m.value === lab.mood)!.label}</strong>
          <span> · {POSE_LABEL[lab.heading]}{lab.pinned ? ' (held)' : ''}</span>
          {lab.pinned && <span> · {lab.done} of {lab.groups} {lab.groups === 1 ? 'fold' : 'folds'}</span>}
        </p>
        <div class="lab-row">
          <Button size="sm" onClick={() => lab.setCount((n) => n + 1)}>New suggestion</Button>
          <Button size="sm" onClick={() => lab.setCount((n) => Math.max(0, n - 1))} disabled={lab.count === 0}>Fix one</Button>
          <Button size="sm" onClick={lab.togglePlace}>Move aside</Button>
        </div>
        {ed && <span class="lab-sub">{ed.isSculpt ? 'Select a step in the timeline to scrub to it.' : 'Straight creases, folded in order.'}</span>}
      </div>
    </div>
  );
}

export function Workspace({ lab, ed }: { lab: Lab; ed: EditorState | null }) {
  const [layout, setLayout] = useLayout();
  const offered = lab.edit ? OFFERED_EDIT : OFFERED_BROWSE;
  const canPlay = !!lab.pinned && lab.groups > 0;
  const fold = lab.fold ?? 1;

  const editor: EditorActions | null = ed && lab.edit
    ? {
        canUndo: ed.canUndo,
        canRedo: ed.canRedo,
        canReset: ed.edited,
        hasNotation: ed.writable,
        hasStep: ed.isSculpt && !!ed.step,
        canResetMotion: ed.canResetMotion,
        undo: ed.undo,
        redo: ed.redo,
        reset: ed.reset,
        copyNotation: ed.copyNotation,
        copyTypeScript: ed.copyTypeScript,
        copyStep: ed.copyStep,
        exportNotation: ed.exportNotation,
        exportTypeScript: ed.exportTypeScript,
        importNotation: ed.importNotation,
        resetMotion: ed.resetMotion,
      }
    : null;

  const menus = buildMenus({
    layout,
    offered,
    togglePanel: (id) => setLayout((l) => toggle(l, id)),
    resetLayout: () => setLayout(defaultLayout),
    focusPreview: () => setLayout(focusPreview),
    editing: lab.edit,
    setEditing: lab.setEdit,
    models: lab.models,
    model: lab.pinned,
    openModel: (name) => lab.choosePose(name as PoseName),
    canPlay,
    playing: lab.playing,
    play: lab.togglePlay,
    restart: lab.restart,
    stepBack: () => lab.stepBy(-1),
    stepNext: () => lab.stepBy(1),
    canStepBack: canPlay && lab.done > 0,
    canStepNext: canPlay && lab.done < lab.groups,
    flat: () => lab.scrub(0),
    folded: () => lab.scrub(1),
    cycling: lab.cycling,
    toggleCycle: lab.toggleCycle,
    editor,
  });

  // Shortcuts, for when focus is not in a field or on a control.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const t = e.target;
    const field = t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    if (mod && e.key.toLowerCase() === 'z' && !field && editor) {
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
      return;
    }
    if (mod || e.altKey || ownsKey(t)) return;
    if (e.key === ' ' && canPlay) lab.togglePlay();
    else if (e.key === 'Home' && canPlay) lab.restart();
    else if (e.key === '[' && canPlay) lab.stepBy(-1);
    else if (e.key === ']' && canPlay) lab.stepBy(1);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const gallery = { mood: lab.mood, pinned: lab.pinned, groups: lab.groups, fold: lab.fold, rev: lab.rev, choosePose: (p: PoseName) => lab.choosePose(p), setMood: lab.setMood, scrub: lab.scrub };
  const panels: PanelView[] = [
    { id: 'preview', body: <PreviewPanel lab={lab} ed={ed} /> },
    { id: 'sequence', body: <SequencePanel {...gallery} /> },
    { id: 'moods', body: <MoodsPanel {...gallery} /> },
    { id: 'models', body: <ModelsPanel {...gallery} /> },
    { id: 'matrix', body: <MatrixPanel {...gallery} /> },
    { id: 'sizes', body: <SizesPanel {...gallery} /> },
  ];
  if (lab.edit) {
    const none = <p class="panel-empty">{lab.pinned === 'flat' ? 'Flat has nothing to edit. Pick a model in the toolbar.' : 'Pick a model in the toolbar to edit it.'}</p>;
    panels.push(
      { id: 'notation', body: ed ? <NotationPanel ed={ed} /> : none },
      { id: 'typescript', body: ed ? <TypeScriptPanel ed={ed} /> : none },
      { id: 'inspector', body: ed ? <InspectorPanel ed={ed} /> : none },
      { id: 'model', body: ed ? <ModelPanel ed={ed} /> : none },
      { id: 'forms', body: ed ? <FormsPanel ed={ed} /> : none },
      { id: 'timeline', body: ed ? <TimelinePanel ed={ed} fold={fold} setFold={lab.scrub} playing={lab.playing} togglePlay={lab.togglePlay} restart={lab.restart} /> : none },
    );
  }

  const toolbar = (
    <>
      <Segmented
        label="Mode"
        value={lab.edit ? 'edit' : 'browse'}
        options={[{ value: 'browse', label: 'Browse' }, { value: 'edit', label: 'Edit model' }]}
        onChange={(v) => lab.setEdit(v === 'edit')}
      />
      <span class="tb-sep" aria-hidden="true" />
      <div class="tb-group" role="group" aria-label="Playback">
        <Button size="sm" variant={lab.playing ? 'quiet' : 'primary'} disabled={!canPlay} onClick={lab.togglePlay} data-testid="play">{lab.playing ? 'Pause' : 'Play'}</Button>
        <Button size="sm" disabled={!canPlay || lab.done <= 0} onClick={() => lab.stepBy(-1)} aria-label="Back a fold" title="Back a fold ([)">‹ Back</Button>
        <Button size="sm" disabled={!canPlay || lab.done >= lab.groups} onClick={() => lab.stepBy(1)} aria-label="Next fold" title="Next fold (])">Next ›</Button>
        <Button size="sm" disabled={!canPlay} onClick={() => lab.scrub(0)}>Flat</Button>
        <Button size="sm" disabled={!canPlay || lab.fold === null} onClick={lab.letItFold} title="Let the buddy fold itself again">Auto</Button>
      </div>
      <input
        class="lab-scrub tb-scrub"
        type="range"
        min="0"
        max="1000"
        value={Math.round(fold * 1000)}
        disabled={!canPlay}
        aria-label="Fold progress"
        onInput={(e) => lab.scrub(Number((e.currentTarget as HTMLInputElement).value) / 1000)}
      />
      <span class="tb-count" aria-hidden="true">{lab.pinned ? `${lab.done} / ${lab.groups}` : ''}</span>
      <span class="tb-sep" aria-hidden="true" />
      <label class="tb-field">
        <span>Model</span>
        <select class="tb-select" value={lab.pose} aria-label="Model" onChange={(e) => lab.choosePose(e.currentTarget.value as PoseName | 'auto')}>
          {POSES.map((p) => (
            <option key={p.value} value={p.value} disabled={lab.edit && p.value === 'auto'}>{p.label}</option>
          ))}
        </select>
      </label>
      <label class="tb-field">
        <span>Mood</span>
        <select class="tb-select" value={lab.mood} aria-label="Mood" onChange={(e) => lab.setMood(e.currentTarget.value as Mood)}>
          {MOODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
      <div class="lab-swatches tb-swatches" role="group" aria-label="Paper">
        {BUDDY_COLORS.map((c) => (
          <button type="button" key={c} class="lab-swatch" aria-pressed={c === lab.paper} aria-label={PAPERS[c].label} title={PAPERS[c].label} style={{ background: PAPERS[c].paper }} onClick={() => lab.setPaper(c)} />
        ))}
      </div>
      <label class="tb-field">
        <span>Movement</span>
        <select class="tb-select" value={lab.motion} aria-label="Movement" onChange={(e) => lab.setMotion(e.currentTarget.value as Liveliness)}>
          {MOTION.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
    </>
  );

  const err = ed?.doc.error;
  const status = (
    <>
      <span class="st-main">
        <strong>{lab.pinned ? POSE_LABEL[lab.pinned] : 'Follow mood'}</strong>
        {lab.pinned && <span> · fold {lab.done} of {lab.groups}</span>}
        {ed?.isSculpt && ed.step && <span> · step {ed.k + 1}: {ed.step.note}</span>}
        {ed?.edited && <span class="ed-badge st-badge">edited</span>}
      </span>
      <span class="st-note" data-bad={ed?.error || err ? '' : undefined}>
        {ed?.error ? `This draft does not fold: ${ed.error}. The buddy keeps the last version that did.` : err ? `Notation, ${err.line ? `line ${err.line}: ` : ''}${err.message}` : (ed?.notice ?? (lab.edit ? 'Edits stay in this browser. Nothing is written to the repo.' : 'Choose Edit model to change the held model.'))}
      </span>
      <span class="st-keys">Space play · [ ] step · Home restart</span>
    </>
  );

  return <Shell menus={menus} toolbar={toolbar} status={status} layout={layout} setLayout={setLayout} panels={panels} />;
}
