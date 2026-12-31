/*
  Playing the buddy the way the product does, without a browser. The extension and the site never pin a model or
  scrub it: they set a mood and let `BuddyMotion` run at the display's rate, so its real fold player, its rests and
  its hand-offs between the flat note and a fold are what people see. `play` steps that at 60 frames a second and keeps
  every frame; the scenarios below are the changes of mood the product makes (src/content/mood.ts).

  tests/buddy-product.test.ts holds these frames to the product's contracts, and scripts/buddy-measure.ts prints
  the same measurements as tables (`pnpm buddy:measure`).
*/
import { BuddyMotion, describe, type Frame, type Mood, type Pose } from '../../src/ui/buddy/character';
import { parseTransform } from '../../scripts/icon-template';
import { POSES } from '../../src/lab/models';
import { poseDef, type PoseDef, type PoseName } from '../../src/ui/buddy/origami';
import { DONE_FOR } from '../../src/content/mood';
import { loops, type V2 } from './buddy-frame';

export const DT = 1 / 60;

/** One frame of a played scenario: what was drawn, and the state of the paper that drew it. */
export interface Shot {
  /** Seconds since the scenario's first action. */
  t: number;
  mood: Mood;
  /** The model the paper is cut as, the one it is heading for, and how far each of its folds has gone. */
  current: PoseName;
  goal: PoseName;
  clock: number[];
  resting: boolean;
  /** Read off the pose: how much of the face and the pad it asks for. */
  face: number;
  pad: number;
  /** How far the note is turned over, in degrees: 0 lying flat, 90 either way edge-on. */
  turn: number;
  frame: Frame;
}

export type Action = readonly [at: number, mood: Mood];

export interface Scenario {
  name: string;
  /** What the product was doing when this happens. */
  note: string;
  start: Mood;
  actions: readonly Action[];
  seconds: number;
  calm?: boolean;
  /** Film it from the moment it mounts, arriving folded in half, instead of from a note at rest. */
  arrives?: boolean;
}

const done = DONE_FOR / 1000;

/** Every change of mood the product makes that moves the paper, and the plain ones around them. */
export const SCENARIOS: readonly Scenario[] = [
  { name: 'arrive', note: 'the buddy mounts: it arrives folded in half and opens out', start: 'clear', actions: [], seconds: 2.5, arrives: true },
  { name: 'checking', note: 'a check runs and finds nothing', start: 'clear', actions: [[0, 'checking'], [2.5, 'clear']], seconds: 5 },
  { name: 'mistake', note: 'a check finds a mistake, which is then fixed (the cheer)', start: 'clear', actions: [[0, 'checking'], [1.5, 'surprised'], [4, 'clear']], seconds: 9.5 },
  { name: 'ideas', note: 'a check finds ideas, which are then dismissed', start: 'clear', actions: [[0, 'curious'], [2.5, 'clear']], seconds: 8 },
  { name: 'error', note: 'the AI check fails, then the next one works', start: 'clear', actions: [[0, 'checking'], [1.5, 'error'], [4.5, 'checking'], [6, 'clear']], seconds: 8 },
  { name: 'paused', note: 'the field cannot be checked, then can', start: 'clear', actions: [[0, 'asleep'], [3, 'clear']], seconds: 6 },
  { name: 'done', note: `a rewrite lands: done for the product's ${done} s, then clear`, start: 'clear', actions: [[0, 'done'], [done, 'clear']], seconds: 9 },
  { name: 'done-held', note: 'done held, as on the options page and in the lab', start: 'clear', actions: [[0, 'done']], seconds: 11 },
  { name: 'done-then-mistake', note: 'a mistake arrives while the done fold is under way', start: 'clear', actions: [[0, 'done'], [2, 'surprised']], seconds: 9 },
  { name: 'done-then-paused', note: 'the field is paused right after a rewrite', start: 'clear', actions: [[0, 'done'], [done, 'asleep'], [8, 'clear']], seconds: 12 },
  { name: 'done-then-checking', note: 'a check starts as the done window ends: from the crane straight to the lifted corner', start: 'clear', actions: [[0, 'done'], [done, 'checking'], [7, 'clear']], seconds: 9 },
  { name: 'paused-then-checking', note: 'the field can be checked again and a check starts: from the standing card to the lifted corner', start: 'clear', actions: [[0, 'asleep'], [2.5, 'checking'], [4.5, 'clear']], seconds: 6.5 },
  { name: 'second-thoughts', note: 'a rewrite lands just as a check starts, and the check wins: the sheet is asked for the crane and then for the corner again', start: 'asleep', actions: [[0, 'checking'], [0.65, 'done'], [0.85, 'checking'], [3, 'clear']], seconds: 5.5, calm: true },
  { name: 'done-calm', note: 'a rewrite lands with movement set to calm', start: 'clear', actions: [[0, 'done'], [done, 'clear']], seconds: 9, calm: true },
];

export const scenario = (name: string): Scenario => {
  const hit = SCENARIOS.find((s) => s.name === name);
  if (!hit) throw new Error(`no scenario called ${name}`);
  return hit;
};

/** Play a scenario at `fps` frames a second (60, as the page would; fewer for a busy one) and keep every frame. */
export function play(sc: Scenario, seed = 7, fps = 60): Shot[] {
  const dt = 1 / fps;
  const m = new BuddyMotion({ mood: sc.start, seed, calm: sc.calm, intro: sc.arrives });
  // Let the note settle on its pad first: the product's buddy has been sitting there.
  if (!sc.arrives) for (let i = 0; i < 240; i++) m.step(DT);
  const queue = [...sc.actions];
  const shots: Shot[] = [];
  const shoot = (t: number, pose: Pose) =>
    shots.push({ t, mood: m.mood, current: m.fold.current, goal: m.fold.goal, clock: [...m.fold.clock], resting: m.fold.resting, face: pose.face, pad: pose.pad, turn: pose.turn, frame: describe(pose) });
  // The frame before anything happens, so the first hand-off has something to be measured against.
  shoot(0, m.pose);
  const frames = Math.round(sc.seconds * fps);
  for (let i = 0; i < frames; i++) {
    const t = i * dt;
    while (queue.length && queue[0]![0] <= t + 1e-9) m.setMood(queue.shift()![1]);
    shoot(t + dt, m.step(dt));
  }
  return shots;
}

const played = new Map<string, Shot[]>();
/** A scenario's frames, played once per frame rate. */
export const shotsOf = (name: string, fps = 60): Shot[] => {
  const key = `${name}@${fps}`;
  return played.get(key) ?? played.set(key, play(scenario(name), 7, fps)).get(key)!;
};

// --- Reading a shot --------------------------------------------------------------------------------------------------

export const def = (name: PoseName): PoseDef => poseDef(name);
/** A model that folds with no face on it: the sculptures and the lab's straight-crease models. */
export const faceless = (name: PoseName) => !!def(name).faceless;
/** Whether any fold of the model has left the flat sheet. */
export const folded = (shot: Pick<Shot, 'clock'>) => shot.clock.some((c) => c > 1e-9);

const slotsOf = (f: Frame) => Object.keys(f).filter(k => /^s\d+:display$/.test(k)).map(k => Number(k.slice(1, -8))).filter((i) => f[`s${i}:display`] === 'inline');

/** How strongly the face is printed anywhere in the frame, 0 when it is not drawn at all. */
export function faceShown(f: Frame): number {
  const look = Number(f['look:opacity'] ?? 1);
  let most = 0;
  for (const i of slotsOf(f)) if (f[`f${i}:display`] === 'inline') most = Math.max(most, look * Number(f[`f${i}:opacity`] ?? 1));
  return most;
}

/** How strongly the props that go with the face are drawn: the z's of sleep, the magnifier, the Ideas doodles. */
export const propsShown = (f: Frame): number => Math.max(...['z1:opacity', 'z2:opacity', 'magnifier:opacity', 'ideas:opacity'].map((key) => Number(f[key] ?? 0)));

/** The opacity of each sheet of the pad, nearest first. */
export const padOpacity = (f: Frame): number[] => [0, 1].map((i) => Number(f[`sheet${i}:opacity`] ?? 1));

const SQUARE: readonly V2[] = [[3.5, 3.5], [20.5, 3.5], [20.5, 20.5], [3.5, 20.5]];

function inside(x: number, y: number, poly: readonly V2[]) {
  let within = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i]!, poly[j]!];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) within = !within;
  }
  return within;
}

/** The paper's panels as drawn, as polygons in the rig's space. */
export const panels = (f: Frame): V2[][] => slotsOf(f).flatMap((i) => loops(f[`p${i}:d`]).map((l) => l.points));

/**
 * The area of the pad (in sheet units, of 289 for a whole sheet) that the paper does not cover: what of it shows.
 * The pad and the paper share the rig's space, so the rig's own transform does not come into it.
 */
export function padShowing(f: Frame): number {
  const paper = panels(f);
  const STEP = 0.125;
  let area = 0;
  for (const i of [0, 1]) {
    const m = parseTransform(f[`sheet${i}:transform`]);
    const sheet = SQUARE.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const);
    const xs = sheet.map((p) => p[0]);
    const ys = sheet.map((p) => p[1]);
    for (let y = Math.min(...ys) + STEP / 2; y < Math.max(...ys); y += STEP) {
      for (let x = Math.min(...xs) + STEP / 2; x < Math.max(...xs); x += STEP) {
        if (inside(x, y, sheet) && !paper.some((p) => inside(x, y, p))) area += STEP * STEP;
      }
    }
  }
  return area;
}

/**
 * How far the paper's outline reaches in each of 32 directions from the middle of the sheet. Two frames whose reaches
 * agree have the same silhouette, to the eye, when the sheet lies flat or nearly so.
 */
export function reach(f: Frame): number[] {
  const pts = panels(f).flat();
  return Array.from({ length: 32 }, (_, k) => {
    const a = (k / 32) * Math.PI * 2;
    return Math.max(...pts.map(([x, y]) => (x - 12) * Math.cos(a) + (y - 12) * Math.sin(a)));
  });
}
/** The most two frames' silhouettes differ by, in sheet units. */
export const shift = (a: Frame, b: Frame) => {
  const [ra, rb] = [reach(a), reach(b)];
  return Math.max(...ra.map((v, i) => Math.abs(v - rb[i]!)));
};

/** Every curve's end point in a path of `M`, `C`, `L` and `Z`: the eye's outline as a polygon. */
function outline(d: string): V2[] {
  const nums = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
  const cmds = d.match(/[MCLZ]/g) ?? [];
  const out: V2[] = [];
  let at = 0;
  for (const c of cmds) {
    if (c === 'Z') continue;
    const take = c === 'C' ? 6 : 2;
    out.push([nums[at + take - 2]!, nums[at + take - 1]!]);
    at += take;
  }
  return out;
}

/**
 * How much of each eye's glint lies off the eye, 0 (all of it on the eye, or no glint) to 1. A glint is a highlight in
 * the eye: any of it on the lid or the paper is a pale dot on the buddy's cheek.
 */
export function glintAstray(f: Frame): number {
  let worst = 0;
  for (const k of ['L', 'R']) {
    if (Number(f[`glint${k}:opacity`] ?? 0) <= 0.02) continue;
    const eye = outline(f[`eye${k}:d`] ?? '');
    const [ex, ey] = parseTransform(f[`eye${k}:transform`]).slice(4) as [number, number];
    const [gx, gy] = parseTransform(f[`glint${k}:transform`]).slice(4) as [number, number];
    const r = Number(f[`glint${k}:r`] ?? 0);
    let off = 0;
    const N = 24;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      if (!inside(gx - ex + r * Math.cos(a), gy - ey + r * Math.sin(a), eye)) off++;
    }
    worst = Math.max(worst, off / N);
  }
  return worst;
}

// --- Timing ----------------------------------------------------------------------------------------------------------

export interface Timeline {
  /** Seconds from the action to the paper resting in the mood's fold, or null if it never does. */
  folded: number | null;
  /** Seconds the fold then stands finished before it starts to open. */
  held: number;
  /** Seconds from the action until the note is flat on its pad again with its face fully back. */
  back: number | null;
  /** The furthest the folds got, as completed folds (2.5 of 5 is half way through the third). */
  furthest: number;
  steps: number;
}

/** What a played scenario did with the fold `pose`: when it stood finished, for how long, and when the note was back. */
export function timeline(shots: readonly Shot[], pose: PoseName): Timeline {
  let [foldedAt, opensAt, back, furthest, steps] = [null as number | null, null as number | null, null as number | null, 0, 0];
  for (const [i, s] of shots.entries()) {
    if (s.current === pose) {
      steps = s.clock.length;
      furthest = Math.max(furthest, s.clock.reduce((a, b) => a + b, 0));
      const full = s.clock.every((c) => c >= 1);
      if (full && foldedAt === null) foldedAt = s.t;
      if (!full && foldedAt !== null && opensAt === null) opensAt = shots[i - 1]!.t;
    } else if (foldedAt !== null && opensAt === null) opensAt = shots[i - 1]!.t;
    const seen = shots.slice(0, i).some((q) => q.current === pose);
    if (seen && back === null && s.current === 'flat' && s.resting && faceShown(s.frame) >= 0.99 && Math.min(...padOpacity(s.frame)) >= 0.99) back = s.t;
  }
  return { folded: foldedAt, held: foldedAt === null ? 0 : (opensAt ?? shots[shots.length - 1]!.t) - foldedAt, back, furthest, steps };
}

/** Seconds from `at` until the buddy shows a face on a resting sheet again (the latency of a state it must show). */
export function faceBackAfter(shots: readonly Shot[], at: number): number | null {
  const hit = shots.find((s) => s.t > at && faceShown(s.frame) >= 0.99 && !faceless(s.current));
  return hit ? hit.t - at : null;
}
