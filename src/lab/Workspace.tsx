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
import { Icon } from './icons';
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
  /** What each fold of the held model does, in order. */
  notes: string[];
  heading: PoseName;
  models: { value: string; label: string }[];
}

const OFFERED_BROWSE: PanelId[] = ['preview', 'sequence', 'moods', 'models', 'matrix', 'sizes'];
const OFFERED_EDIT: PanelId[] = [...OFFERED_BROWSE, 'notation', 'typescript', 'inspector', 'model', 'forms', 'timeline'];

/** A model folded along straight creases has no notation and no vertices: its creases are edited in the inspector. */
const OFFERED_CREASES = OFFERED_EDIT.filter((id) => id !== 'notation' && id !== 'forms');

/** True while a keypress belongs to a control or a text field rather than to the lab's shortcuts. */
function ownsKey(t: EventTarget | null): boolean {
  return t instanceof Element && !!t.closest('input, textarea, select, button, a, [role=slider], [role=separator], [role=tab], [contenteditable=true]');
}

/** How far across the stage a drag travels to fold a model from flat to finished, as a share of its width. */
const DRAG_SPAN = 0.6;

/** The buddy, drawn as large as its dock allows. Drag across it to fold the held model by hand. */
function Stage({ lab }: { lab: Lab }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(216);
  const drag = useRef<{ x: number; fold: number; on: boolean } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // The models reach a little past the note, and the crane rises above it: leave room round the drawing.
    const measure = () => setSize(Math.max(96, Math.min(480, Math.floor((Math.min(el.clientWidth, el.clientHeight) * 0.84) / 8) * 8)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const canFold = !!lab.pinned && lab.groups > 0;
  const end = () => (drag.current = null);
  return (
    <div
      class="pv-stage"
      ref={box}
      data-testid="stage"
      data-folds={canFold || undefined}
      onPointerDown={(e) => {
        if (canFold && e.button === 0) drag.current = { x: e.clientX, fold: lab.fold ?? 1, on: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const moved = e.clientX - d.x;
        if (!d.on) {
          if (Math.abs(moved) < 3) return;
          d.on = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        lab.scrub(d.fold + moved / (e.currentTarget.clientWidth * DRAG_SPAN));
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <Buddy mood={lab.mood} pose={lab.pinned} scrub={lab.pinned ? (lab.edit && lab.fold === null ? 1 : lab.fold) : null} rev={lab.rev} size={size} count={lab.count} place={lab.place} react />
    </div>
  );
}

/** Under the stage while a model is held: play it, step it, or take the slider, with a tick where each fold lands. */
function Transport({ lab }: { lab: Lab }) {
  const fold = lab.fold ?? 1;
  const at = Math.min(lab.groups, Math.ceil(fold * lab.groups - 1e-6));
  const live = lab.fold === null && !lab.edit;
  return (
    <div class="tp" role="group" aria-label="Folds">
      <div class="tp-row">
        <Button size="sm" icon variant="ghost" disabled={lab.done <= 0} onClick={() => lab.stepBy(-1)} aria-label="Back a fold" title="Back a fold ([)"><Icon name="chevron-left" size={16} /></Button>
        <button type="button" class="tp-play" onClick={lab.togglePlay} aria-label={lab.playing ? 'Pause' : 'Play'} title={`${lab.playing ? 'Pause' : 'Play'} (Space)`} data-testid="play"><Icon name={lab.playing ? 'pause' : 'play'} size={16} /></button>
        <Button size="sm" icon variant="ghost" disabled={lab.done >= lab.groups} onClick={() => lab.stepBy(1)} aria-label="Next fold" title="Next fold (])"><Icon name="chevron-right" size={16} /></Button>
        <div class="tp-track">
          <input
            class="tb-scrub"
            type="range"
            min="0"
            max="1000"
            value={Math.round(fold * 1000)}
            aria-label="Fold progress"
            aria-valuetext={at ? `Fold ${at} of ${lab.groups}: ${lab.notes[at - 1] ?? ''}` : 'Flat sheet'}
            onInput={(e) => lab.scrub(Number((e.currentTarget as HTMLInputElement).value) / 1000)}
          />
          <div class="tp-ticks" aria-hidden="true">
            {Array.from({ length: lab.groups + 1 }, (_, i) => (
              <span key={i} data-past={i / lab.groups <= fold + 1e-6 || undefined} style={{ left: `${(i / lab.groups) * 100}%` }} />
            ))}
          </div>
        </div>
        {!lab.edit && <Button size="sm" variant="quiet" class="tp-live" aria-pressed={live} onClick={lab.letItFold} title="Let the buddy fold itself, as it does in the product">Live</Button>}
      </div>
      <p class="tp-note">
        {live ? <strong>{POSE_LABEL[lab.pinned!]}, folding itself</strong> : at ? <><strong>{lab.notes[at - 1]}</strong><span> · fold {at} of {lab.groups}</span></> : <><strong>Flat sheet</strong><span> · {lab.groups} {lab.groups === 1 ? 'fold' : 'folds'} to go</span></>}
      </p>
    </div>
  );
}

function PreviewPanel({ lab }: { lab: Lab }) {
  return (
    <div class="pv">
      <Stage lab={lab} />
      <div class="pv-bar">
        {lab.pinned && lab.groups > 0 ? (
          <Transport lab={lab} />
        ) : (
          <>
            <p class="lab-now" aria-live="polite">
              <strong>{MOODS.find((m) => m.value === lab.mood)!.label}</strong>
              <span> · {POSE_LABEL[lab.heading]}</span>
            </p>
            <div class="lab-row">
              <Button size="sm" onClick={() => lab.setCount((n) => n + 1)}>New suggestion</Button>
              <Button size="sm" onClick={() => lab.setCount((n) => Math.max(0, n - 1))} disabled={lab.count === 0}>Fix one</Button>
              <Button size="sm" onClick={lab.togglePlace}>Move aside</Button>
              <Button size="sm" aria-pressed={lab.cycling} onClick={lab.toggleCycle}>{lab.cycling ? 'Stop' : 'Play every mood'}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function Workspace({ lab, ed }: { lab: Lab; ed: EditorState | null }) {
  const [layout, setLayout] = useLayout();
  const offered = !lab.edit ? OFFERED_BROWSE : ed && !ed.isSculpt ? OFFERED_CREASES : OFFERED_EDIT;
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

  const gallery = { mood: lab.mood, pinned: lab.pinned, groups: lab.groups, notes: lab.notes, fold: lab.fold, rev: lab.rev, choosePose: (p: PoseName) => lab.choosePose(p), setMood: lab.setMood, scrub: lab.scrub };
  const panels: PanelView[] = [
    { id: 'preview', body: <PreviewPanel lab={lab} /> },
    { id: 'sequence', body: <SequencePanel {...gallery} /> },
    { id: 'moods', body: <MoodsPanel {...gallery} /> },
    { id: 'models', body: <ModelsPanel {...gallery} /> },
    { id: 'matrix', body: <MatrixPanel {...gallery} /> },
    { id: 'sizes', body: <SizesPanel {...gallery} /> },
  ];
  if (lab.edit) {
    const none = <p class="panel-empty">Pick a model in the toolbar to edit it.</p>;
    panels.push(
      { id: 'notation', body: ed ? <NotationPanel ed={ed} /> : none },
      { id: 'typescript', body: ed ? <TypeScriptPanel ed={ed} /> : none },
      { id: 'inspector', body: ed ? <InspectorPanel ed={ed} /> : none },
      { id: 'model', body: ed ? <ModelPanel ed={ed} /> : none },
      { id: 'forms', body: ed ? <FormsPanel ed={ed} /> : none },
      { id: 'timeline', body: ed ? <TimelinePanel ed={ed} fold={fold} setFold={lab.scrub} /> : none },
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
      <label class="tb-field">
        <span>Model</span>
        <select class="tb-select" value={lab.pose} aria-label="Model" onChange={(e) => lab.choosePose(e.currentTarget.value as PoseName | 'auto')}>
          {POSES.filter((p) => !lab.edit || (p.value !== 'auto' && p.value !== 'flat')).map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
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
        {ed?.isSculpt && ed.step && <span> · step {ed.k + 1}: {ed.step.note}</span>}
        {ed?.edited && <span class="ed-badge st-badge">edited</span>}
      </span>
      <span class="st-note" data-bad={ed?.error || err ? '' : undefined}>
        {ed?.error ? `This draft does not fold: ${ed.error}. The buddy keeps the last version that did.` : err ? `Notation, ${err.line ? `line ${err.line}: ` : ''}${err.message}` : (ed?.notice ?? (lab.edit ? 'Edits stay in this browser. Nothing is written to the repo.' : lab.pinned ? 'Drag across the buddy to fold it by hand.' : 'Pick a model to hold it and fold it by hand.'))}
      </span>
      <span class="st-keys">Space plays · [ and ] step · Home restarts</span>
    </>
  );

  return <Shell menus={menus} toolbar={toolbar} status={status} layout={layout} setLayout={setLayout} panels={panels.filter((p) => offered.includes(p.id))} />;
}
