/*
  The buddy lab: every mood, every origami model and the small reactions, with the paper
  colours and the movement levels to try them in. It is a workbench for people changing the
  buddy, not part of the product: the extension builds it only in test and dev builds
  (buddy-lab.html), and the site serves it unlinked and noindexed at /buddy-lab.

  It is an application, not a page: menus, a toolbar, docked panels and a status bar fill the
  window (Workspace.tsx). Pick a model and watch the sheet fold into it, or drag across the buddy to
  fold it by hand; the gallery views sit in tabs beside the preview. Edit opens
  the editor's panels (src/lab/editor): notation, inspector, timeline and more.

  The query string sets the starting state, which helps screenshots, by id or by
  the name the lab shows (src/lab/params.ts):
  ?mood=ideas&pose=crane&fold=0.6&paper=sky&motion=still
*/

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { paperVars, type BuddyColor } from '../ui/buddy/palette';
import { poseFor, type Liveliness, type Mood } from '../ui/buddy/character';
import { foldAtTime, foldNotes, timeAt, timelineOf } from './playback';
import { POSE_NAMES, useDraft, type LabPoseName as PoseName } from './models';
import { foldGroups, groupStretch, poseDef } from '../ui/buddy/origami';
import { setLiveliness } from '../ui/buddy/runner';
import { loadDrafts } from './editor/draft';
import { useEditor } from './editor/useEditor';
import { POSES, readParams } from './params';
import { Workspace, type Lab } from './Workspace';

/** The cycle: each mood held long enough for its fold to land, with a fix-everything cheer in the middle. */
const SCRIPT: [Mood, number][] = [
  ['clear', 1.6],
  ['checking', 3.2],
  ['curious', 2.2],
  ['surprised', 2.2],
  ['clear', 3.8],
  ['error', 2.4],
  ['checking', 1.4],
  ['done', 4.6],
  ['asleep', 2.8],
];

const MODEL_OPTIONS = POSES.filter((p) => p.value !== 'auto');

const start = readParams(location.search);
// Before the first buddy mounts, so a still start never plays the intro.
setLiveliness(start.motion);
// Edits kept from an earlier visit (the editor, src/lab/editor) are applied before any buddy draws.
for (const [name, def] of Object.entries(loadDrafts())) {
  try {
    if ((POSE_NAMES as string[]).includes(name)) useDraft(name, def);
  } catch {
    // A draft that no longer builds is left in storage, unused.
  }
}

export function BuddyLab() {
  const [mood, setMood] = useState<Mood>(start.mood);
  const [pose, setPose] = useState<PoseName | 'auto'>(start.pose === 'auto' && start.fold !== null ? 'crane' : start.pose);
  const [paper, setPaper] = useState<BuddyColor>(start.paper);
  const [motion, setMotion] = useState<Liveliness>(start.motion);
  const [count, setCount] = useState(0);
  const [place, setPlace] = useState('a');
  const [cycling, setCycling] = useState(false);
  /** How far through the held model's folds: a number while scrubbing or playing, null to let the buddy fold itself. */
  const [fold, setFold] = useState<number | null>(start.fold);
  const [playing, setPlaying] = useState(false);
  const [edit, setEdit] = useState(start.edit);
  /** Bumped by every edit so each buddy redraws; `epoch` remounts them when the editor needs more facet slots. */
  const [rev, setRev] = useState(0);
  const [epoch, setEpoch] = useState(0);
  const step = useRef(0);

  useEffect(() => setLiveliness(motion), [motion]);

  // The lab is an application: the window does not scroll, the panels do.
  useEffect(() => {
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = was;
    };
  }, []);

  // Edit mode holds one real model, folded to a number so the editor can scrub it, and shows in the address.
  useEffect(() => {
    if (!edit) return;
    setCycling(false);
    if (pose === 'auto' || pose === 'flat') setPose('crane');
    setFold((f) => f ?? 1);
  }, [edit, pose]);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (edit) q.set('edit', '1');
    else q.delete('edit');
    if (edit && pose !== 'auto') q.set('pose', pose);
    const s = q.toString();
    history.replaceState(null, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`);
  }, [edit, pose]);
  const toggleEdit = (on: boolean) => {
    if (on) {
      setEpoch((n) => n + 1);
    }
    setPlaying(false);
    setEdit(on);
  };

  useEffect(() => {
    for (const [k, v] of Object.entries(paperVars(paper))) document.documentElement.style.setProperty(k, v);
  }, [paper]);

  useEffect(() => {
    if (!cycling) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const [m, hold] = SCRIPT[step.current % SCRIPT.length]!;
      step.current++;
      setMood(m);
      timer = setTimeout(next, hold * 1000);
    };
    setPose('auto');
    setFold(null);
    setPlaying(false);
    next();
    return () => clearTimeout(timer);
  }, [cycling]);

  // Bumped by Restart so a loop that is already running starts over.
  const [restarts, setRestarts] = useState(0);
  const pinned = pose === 'auto' ? null : pose;
  const groups = pinned ? foldGroups(pinned).length : 0;

  // Playing: fold step by step with a short rest between folds, wait, unfold the same way, wait, and again.
  // Reduced motion (or Still) jumps from fold to fold instead of moving between them.
  // A layout effect, so a pause or a scrub stops the loop before its next frame can write over it.
  useLayoutEffect(() => {
    if (!playing || !pinned || groups === 0) return;
    const reduced = motion === 'still' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tl = timelineOf(groupStretch(pinned));
    let raf = 0;
    let last = performance.now();
    let dir = 1;
    let hold = 0;
    // Seconds along the timeline.
    let s = timeAt(tl, fold ?? 0);
    const jump = (f: number) => (reduced ? Math.ceil(f * groups - 1e-6) / groups : f);
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (hold > 0) hold -= dt;
      else {
        s += dir * dt;
        if (s >= tl.total || s <= 0) {
          s = Math.min(tl.total, Math.max(0, s));
          dir = -dir;
          hold = 0.9;
        }
        setFold(jump(foldAtTime(tl, s)));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, pinned, groups, motion, restarts, rev]);

  const scrub = (t: number) => {
    setCycling(false);
    setPlaying(false);
    setFold(Math.min(1, Math.max(0, t)));
  };
  const done = Math.round((fold ?? 1) * groups);
  const lab: Lab = {
    mood,
    setMood: (m) => (setCycling(false), setMood(m)),
    pose,
    // A model folds itself on arrival; the scrubber takes over when touched.
    choosePose: (p) => (setCycling(false), setPlaying(false), setPose(p), setFold(null)),
    paper,
    setPaper,
    motion,
    setMotion,
    count,
    setCount,
    place,
    togglePlace: () => setPlace((p) => (p === 'a' ? 'b' : 'a')),
    cycling,
    toggleCycle: () => setCycling((c) => !c),
    fold,
    scrub,
    playing,
    togglePlay: () => (playing ? setPlaying(false) : (setFold((f) => (f === null || f >= 1 ? 0 : f)), setPlaying(true), setCycling(false))),
    restart: () => (setCycling(false), setFold(0), setPlaying(true), setRestarts((n) => n + 1)),
    stepBy: (d) => scrub((done + d) / groups),
    letItFold: () => (setPlaying(false), setFold(null)),
    edit,
    setEdit: toggleEdit,
    rev,
    pinned,
    groups,
    done,
    notes: pinned ? foldNotes(poseDef(pinned)) : [],
    // Under Still the buddy holds a mood's resting fold, so the label names the one on show.
    heading: pinned ?? poseFor(mood, { reduced: motion === 'still' || matchMedia('(prefers-reduced-motion: reduce)').matches }),
    models: MODEL_OPTIONS,
  };

  return (
    <div class="lab" key={epoch}>
      {edit && pinned && pinned !== 'flat' ? (
        <EditHost key={pinned} lab={lab} name={pinned} setPlaying={setPlaying} onEdited={() => setRev((n) => n + 1)} />
      ) : (
        <Workspace lab={lab} ed={null} />
      )}
    </div>
  );
}

/** Holds the editor's state for one model; a different model remounts it with that model's draft. */
function EditHost({ lab, name, setPlaying, onEdited }: { lab: Lab; name: PoseName; setPlaying: (p: boolean) => void; onEdited: () => void }) {
  const ed = useEditor({ name, setFold: lab.scrub, setPlaying, onEdited });
  return <Workspace lab={lab} ed={ed} />;
}
