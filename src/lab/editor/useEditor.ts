/*
  The buddy lab's editor state: pick a model in the lab, press Edit, and change its definition by
  hand. Every change is swapped into the held model in memory (useDraft in ../models.ts), so the
  buddy folds with the edit at once, with no rebuild. Edits are kept in this browser (localStorage),
  never written to the repo: "Copy as TypeScript" gives the snippet to paste into models.ts or a model's own file.
  The panels (panels.tsx) and the menus draw from what this returns.
*/

import { creaseGroups } from '../playback';
import { useRef, useState } from 'preact/hooks';
import { POSES, useDraft, type LabPoseName as PoseName } from '../models';
import { buildDef, type PoseDef } from '../../ui/buddy/origami';
import type { BuiltSculpt, SculptDef, SculptStep } from '../../ui/buddy/sculpt';
import { download, fileName, pickText } from '../shell/files';
import { loadDrafts, normalize, saveDrafts, toTypeScript } from './draft';
import { formatNotation, stepText } from './notation';
import { useNotationDoc } from './useNotationDoc';

/** How far through its folds a model is once step or crease `k` (0-based) has landed. */
export function progressAfter(def: PoseDef, k: number): number {
  if (def.sculpt) return Math.min(k + 1, def.sculpt.steps.length) / (def.sculpt.steps.length || 1);
  const groups = creaseGroups(def);
  const g = groups.findIndex((row) => row.includes(k));
  return g < 0 ? 1 : (g + 1) / groups.length;
}

/** Folds the buddy with `def`, or says why it can't: the draft keeps what was typed, the buddy the last definition that built. */
function tryDraft(name: PoseName, def: PoseDef): string | null {
  try {
    useDraft(name, def);
    return null;
  } catch (e) {
    // The engine counts creases from 0; the editor numbers them from 1.
    return (e instanceof Error ? e.message : String(e)).replace(new RegExp(`^(sculpt|${name}): `), '').replace(/crease (\d+)/, (_, n) => `crease ${Number(n) + 1}`);
  }
}

interface Options {
  name: PoseName;
  setFold: (t: number) => void;
  setPlaying: (p: boolean) => void;
  /** Called after each change so every buddy on the page redraws. */
  onEdited: () => void;
}

export function useEditor({ name, setFold, setPlaying, onEdited }: Options) {
  const [draft] = useState(() => loadDrafts()[name]);
  const [def, setDef] = useState<PoseDef>(() => draft ?? normalize(POSES[name]));
  const [past, setPast] = useState<PoseDef[]>([]);
  const [future, setFuture] = useState<PoseDef[]>([]);
  const [sel, setSelRaw] = useState(0);
  // A draft kept from an earlier visit may not fold, so it is tried here as well as on every edit.
  const [error, setError] = useState<string | null>(() => (draft ? tryDraft(name, draft) : null));
  const [notice, setNotice] = useState<string | null>(null);
  const [jump, setJump] = useState<{ step: number; id: number } | null>(null);
  const [edited, setEdited] = useState(!!draft);
  const last = useRef(0);
  const lastBuilt = useRef<BuiltSculpt | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const isSculpt = !!def.sculpt;
  let built = lastBuilt.current;
  try {
    built = def.sculpt ? (buildDef(def, name).sculpt ?? null) : null;
    lastBuilt.current = built;
  } catch {
    // The draft does not fold right now; the timeline keeps the last version that did.
  }
  const count = def.sculpt ? def.sculpt.steps.length : def.creases.length;
  const k = Math.min(sel, Math.max(0, count - 1));

  const commit = (next: PoseDef) => {
    setDef(next);
    setError(tryDraft(name, next));
    const drafts = loadDrafts();
    drafts[name] = next;
    saveDrafts(drafts);
    setEdited(true);
    onEdited();
  };

  /** `fresh` takes an undo point; continuous edits (a drag, typing a number) share one for a moment. */
  const change = (next: PoseDef, fresh = true) => {
    const now = Date.now();
    // A drag keeps changing the definition it started from: pausing in the middle must not take a second undo point.
    if (fresh || now - last.current > 700) setPast((p) => (p[p.length - 1] === def ? p : [...p.slice(-60), def]));
    last.current = fresh ? 0 : now;
    setFuture([]);
    commit(next);
  };
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([def, ...future]);
    commit(prev);
  };
  const redo = () => {
    const [next, ...rest] = future;
    if (!next) return;
    setFuture(rest);
    setPast([...past, def]);
    commit(next);
  };

  const select = (i: number) => {
    setSelRaw(i);
    setPlaying(false);
    setFold(progressAfter(def, i));
  };
  /** Select a step and also move the notation caret to it. */
  const reveal = (i: number) => {
    select(i);
    setJump((j) => ({ step: i, id: (j?.id ?? 0) + 1 }));
  };

  const reset = () => {
    useDraft(name, null);
    const drafts = loadDrafts();
    delete drafts[name];
    saveDrafts(drafts);
    setDef(normalize(POSES[name]));
    setPast([]);
    setFuture([]);
    setError(null);
    setEdited(false);
    setSelRaw(0);
    onEdited();
  };

  const editStep = (index: number, patch: Partial<SculptStep>, fresh = true) =>
    change({ ...def, sculpt: { ...def.sculpt!, steps: def.sculpt!.steps.map((st, i) => (i === index ? { ...st, ...patch } : st)) } }, fresh);
  const writeSteps = (next: SculptDef) => change({ ...def, sculpt: next }, false);
  const checkSteps = (next: SculptDef) => void buildDef({ ...def, sculpt: next }, name);
  const writable = !!def.sculpt && formatNotation(def.sculpt) !== null;
  const doc = useNotationDoc(writable ? def.sculpt : undefined, checkSteps, writeSteps);

  const ts = toTypeScript(name, def);
  const say = (message: string) => {
    setNotice(message);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2600);
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      say(`Copied ${what}`);
    } catch {
      say(`Could not copy ${what}: select the text and copy it`);
    }
  };
  const step = def.sculpt?.steps[k];

  return {
    name,
    def,
    isSculpt,
    built,
    count,
    k,
    step,
    error,
    notice,
    edited,
    jump,
    doc,
    writable,
    ts,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    change,
    undo,
    redo,
    reset,
    select,
    reveal,
    editStep,
    say,
    copyNotation: () => copy(doc.text, 'notation'),
    copyTypeScript: () => copy(ts, 'TypeScript'),
    copyStep: () => copy(stepText(doc.text, k) ?? '', `step ${k + 1}`),
    exportNotation: () => {
      download(fileName(name, 'fold.txt'), `${doc.text}\n`);
      say(`Saved ${fileName(name, 'fold.txt')}`);
    },
    exportTypeScript: () => {
      download(fileName(name, 'ts'), `${ts}\n`);
      say(`Saved ${fileName(name, 'ts')}`);
    },
    importNotation: async () => {
      const text = await pickText();
      if (text === null) return;
      doc.replace(text.replace(/\s+$/, ''));
      say('Opened notation file');
    },
    resetMotion: () => step && editStep(k, { ease: undefined, bounce: undefined, time: undefined, pop: undefined }),
    canResetMotion: !!step && (step.ease !== undefined || step.bounce !== undefined || step.time !== undefined || !!step.pop),
  };
}

export type EditorState = ReturnType<typeof useEditor>;
