/*
  Origami: the note folds along real creases.

  A pose is an ordered list of creases. Each crease is a line across the sheet as
  it lies after the earlier flat folds, a point on the side that moves, and an
  angle (positive is a valley: the flap comes towards you; negative a mountain).
  Building a pose cuts the square into facets along every crease, works out which
  facets each fold carries and how the layers stack once a fold lies flat. Drawing
  it composes one rotation per crease about the crease's current position, so
  folds chain like real paper: a fold made after another rides along with it.

  Moving between two poses never crosses creases: the old pose unfolds in reverse
  (last fold first) until the sheet is flat, the facets are swapped, and the new
  pose folds in order. `FoldPlayer` runs that; `render` turns its state into
  polygons and the affine map that carries the printed face along with each facet.
  Nothing here touches the DOM, so it is tested by stepping time by hand.
*/

import { clamp, crease, EASE, ease, lerp, PRESS } from './motion';
import { doubleArea, EYE, facesYou, lightOn, LAYER, SHEET, about, apply, compose, euler, ID, invert, landFlap, type Mat, type V3 } from './mat';
import { paintOrder, ridgesOf, shadesOf, type Ridge, type Shade } from './layers';
import { MODELS } from './models';
import { buildSculpt, creaseOfBend, renderSculpt, type BuiltSculpt, type SculptDef } from './sculpt';
import { n2 as r2 } from './format';

export type V2 = readonly [number, number];

/** The sheet in the buddy's 24-unit space: a 17-unit square. */
export { SHEET } from './mat';
const toSheet = ([u, v]: V2): V2 => [SHEET.x + SHEET.size * u, SHEET.y + SHEET.size * v];

export interface Crease {
  /** Two points on the crease, in the 0..1 square, where they lie after the earlier flat folds. */
  from: V2;
  to: V2;
  /** A point on the side that moves. */
  toward: V2;
  /** Degrees. Positive is a valley fold (the flap comes towards the paper's face), negative a mountain. */
  angle: number;
  /** Folds at the same time as the crease before it (it must not depend on it). */
  with?: boolean;
  /** Pick a layer: only paper whose unfolded position is in this half of the sheet, or in this convex polygon (0..1 square), is cut and moved. */
  only?: 'left' | 'right' | readonly V2[];
  /** Only paper lying inside this convex polygon (0..1 square) after the earlier folds is cut and moved: a fold that spans part of the sheet. */
  within?: readonly V2[];
  /** What the step does, for the lab's step list ("Fold the wings up"). */
  note?: string;
  /**
   * Bend the paper instead of hinging it: the flap bows as it is carried over, and the bend draws in towards the
   * crease as it lands. The number is how much of the flap still curls once folded, 0 (pressed to a sharp crease) to
   * about 0.5 (a loose curl). Needs whole paper: not with `only` or `within`.
   */
  roll?: number;
}

/** One line a pose is cut along: a crease, or one of the soft lines a rolled crease bends over. */
interface Cut extends Crease {
  roll?: undefined;
  bend?: Bend;
}

/** One line of a rolled fold: how far from the crease it lies, and how much paper bends there, both as shares of the flap's depth. */
interface Bend {
  /** The rolled fold's angle as a whole; its lines share it. */
  total: number;
  s: number;
  cell: number;
  /** Every line's place and width, for sharing the angle out. */
  all: readonly (readonly [number, number])[];
  rest: number;
}

/** Where a rolled flap bends, as shares of its depth from the crease outwards: close together where the bend draws in. */
const BENDS = [0, 0.07, 0.15, 0.24, 0.35, 0.48, 0.64] as const;
/** How far up the flap the bend spreads (e-folding, as a share of its depth) while it is carried over. */
const BOW = 0.75;

/** How much of a rolled fold's angle one of its lines takes when the fold is `t` of the way (0 to 1). */
function shareOf(b: Bend, t: number): number {
  const drawn = ease(EASE.smooth, clamp((t - 0.3) / 0.7, 0, 1));
  const reach = Math.max(1e-4, lerp(BOW, b.rest * 0.6, drawn));
  const weigh = (s: number, cell: number) => cell * Math.exp(-s / reach);
  return weigh(b.s, b.cell) / b.all.reduce((sum, [s, cell]) => sum + weigh(s, cell), 0);
}

/**
 * The lines a pose is cut along. A rolled crease becomes several, from the flap's tip inwards with the crease itself
 * last: each is then given where the paper still lies, and a flap pressed flat turns about its real crease alone.
 */
function cutsOf(creases: readonly Crease[]): Cut[] {
  return creases.flatMap((c): Cut[] => {
    const { roll, ...cut } = c;
    if (roll === undefined) return [cut];
    const [dx, dy] = [c.to[0] - c.from[0], c.to[1] - c.from[1]];
    const len = Math.hypot(dx, dy);
    const side = Math.sign(cross2(c.from, c.to, c.toward));
    const out: V2 = [(-dy / len) * side, (dx / len) * side];
    const deep = Math.max(...([[0, 0], [1, 0], [1, 1], [0, 1]] as V2[]).map(([u, v]) => (u - c.from[0]) * out[0] + (v - c.from[1]) * out[1]));
    // The paper each line answers for: half way to its neighbours on either side.
    const all = BENDS.map((s, i) => {
      const before = i ? (BENDS[i - 1]! + s) / 2 : 0;
      const after = i < BENDS.length - 1 ? (s + BENDS[i + 1]!) / 2 : s + (s - BENDS[i - 1]!) / 2;
      return [s, after - before] as const;
    });
    const shift = (p: V2, s: number): V2 => [p[0] + out[0] * s * deep, p[1] + out[1] * s * deep];
    return all
      .map(([s, cell], i): Cut => {
        const bend: Bend = { total: c.angle, s, cell, all, rest: roll };
        const angle = i || roll ? c.angle * shareOf(bend, 1) : c.angle;
        return { ...cut, from: shift(c.from, s), to: shift(c.to, s), toward: shift(c.toward, s), angle, bend };
      })
      .reverse()
      .map((one, i) => (i ? { ...one, with: true } : one));
  });
}

/** How the whole folded shape is turned to face you: degrees about x, y and z, then a shift and a scale. */
export interface View {
  rx: number;
  ry: number;
  rz: number;
  x: number;
  y: number;
  s: number;
  /** A turn about z made first, with the first fold: the sheet is turned on the table so its crease runs level. */
  pre?: number;
  /** Turn about a line through the middle of the sheet at `axis` degrees (0 is along x), by `by` degrees, before the rest. */
  tilt?: { axis: number; by: number };
}

export interface PoseDef {
  /** Straight creases, folded in order. A sculpture has none: it has `sculpt` instead. */
  creases: readonly Crease[];
  /** A model that needs more than straight creases (a crane): a crease pattern of shared-vertex panels, folded step by step. */
  sculpt?: SculptDef;
  view: View;
  /** How much of the pad behind still shows: 1 for a note on its pad, 0 once it has left it. */
  pad: number;
  /** Hide the printed face as it folds (a crane has no face to show). */
  faceless?: boolean;
  /** Drift and bank once the paper has folded into a flying model. */
  flies?: boolean;
  /** Shown in the lab. */
  label?: string;
  /** Seconds per fold. */
  pace?: number;
  /** A celebration: leaving for a fold with a face, it opens all its folds at once instead of one by one. */
  exit?: boolean;
  /** What the buddy may hold up once this fold has landed (and its face is on). */
  props?: readonly Prop[];
}

/** Things the buddy holds beside its face: the checking magnifier and the doodles of an idea. */
export type Prop = 'magnifier' | 'ideas';

/** The product's models (models.ts). */
export type ModelName = keyof typeof MODELS;
/** Any model the paper can be cut as: the product's, or one the buddy lab defined. */
export type PoseName = ModelName | (string & {});

/** Every model by name. The product's are here from the start; the buddy lab adds its own and its drafts. */
const registry = new Map<PoseName, PoseDef>(Object.entries(MODELS));

/**
 * Define a model, or replace one, in memory, and forget what was cut from the old one: every buddy folds the new
 * definition from its next frame. The buddy lab uses it for its models and its editor's drafts; the product never
 * calls it.
 */
export function defineModel(name: PoseName, def: PoseDef) {
  registry.set(name, def);
  cache.delete(name);
}

export function poseDef(name: PoseName): PoseDef {
  const def = registry.get(name);
  if (!def) throw new Error(`Missing fold definition: ${name}`);
  return def;
}

const cross2 = (a: V2, b: V2, p: V2) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

const area = (points: readonly V2[]) => doubleArea(points) / 2;

function centroid(poly: readonly V2[]): V2 {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [x / poly.length, y / poly.length];
}

/** Cut a convex polygon along the line a-b: the part on its left and the part on its right. */
export function split(poly: readonly V2[], a: V2, b: V2): [V2[], V2[]] {
  const left: V2[] = [];
  const right: V2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const sp = cross2(a, b, p);
    const sq = cross2(a, b, q);
    if (sp >= -1e-9) left.push(p);
    if (sp <= 1e-9) right.push(p);
    if ((sp > 1e-9 && sq < -1e-9) || (sp < -1e-9 && sq > 1e-9)) {
      const t = sp / (sp - sq);
      const x: V2 = [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
      left.push(x);
      right.push(x);
    }
  }
  const keep = (s: V2[]) => (s.length >= 3 && Math.abs(area(s)) > 1e-4 ? s : []);
  return [keep(left), keep(right)];
}

// ---- Building a pose -------------------------------------------------------------------

export interface Facet {
  /** The facet as cut from the unfolded sheet, in the 24-unit space. */
  poly: V2[];
  /** Which folds carry it, one flag per crease. */
  moves: boolean[];
  /** Whether it overlaps where the face is printed. */
  face: boolean;
  /** The SVG path of `poly`. */
  d: string;
}

export interface Step {
  /** The facet that holds still and carries the crease. */
  ref: number;
  /** The crease, in the unfolded sheet's coordinates on `ref`, oriented so a positive turn is a valley. */
  a: V3;
  b: V3;
  angle: number;
  flat: boolean;
  /** The step's progress is its time: a sculpture eases each of its hinges itself (see sculpt.ts). */
  linear?: boolean;
  /** Index of the first crease of the group it folds with. */
  group: number;
  /** Set on every line of a rolled fold: how its angle is shared out as it goes. */
  bend?: Bend;
  /** A line the paper only bends over, beside a rolled fold's crease: it leaves no mark. */
  soft?: boolean;
}

export interface Folded {
  name: PoseName;
  def: PoseDef;
  facets: Facet[];
  steps: Step[];
  /** Per number of completed folds, each facet's lift off the sheet so stacked layers draw in order. */
  lift: number[][];
  /** The facet the face is printed on once folded: the one in the middle of the sheet (-1: none, the sculpture has no face). */
  panel: number;
  /** Set for a sculpture: its panels are the facets and each step is one stage of its folding. */
  sculpt?: BuiltSculpt;
  /** The folds grouped as they play: each inner list folds together, the lists run in order. */
  groups: number[][];
  /** For each fold, the index of its group in `groups`. */
  groupOf: number[];
  /** How many paces each group takes (a sculpture's many-hinge step plays longer than a lone fold). */
  stretch: number[];
  /** For each group, how far the one before it has gone (0 to 1) when it starts: a hand reaches for the next flap as this one lands. */
  lead: number[];
}

/** Group the folds as they play, once, so the player never works it out per frame. */
function grouped(f: Omit<Folded, 'groups' | 'groupOf' | 'stretch' | 'lead'>): Folded {
  const groups: number[][] = [];
  const groupOf: number[] = [];
  for (const [i, st] of f.steps.entries()) {
    const last = groups[groups.length - 1];
    if (last && st.group === f.steps[last[0]!]!.group) last.push(i);
    else groups.push([i]);
    groupOf.push(groups.length - 1);
  }
  const span = f.sculpt?.span;
  const stretch = groups.map((g) => (span ? Math.max(...g.map((i) => span[i] ?? 1)) : 1));
  // The next flap is picked up as this one lands; only the press overlaps, so every fold is seen on its own.
  const lead = groups.map((_, i) => (i && !f.sculpt ? PRESS : 1));
  return { ...f, groups, groupOf, stretch, lead };
}

/** Where the face is printed, with room for it to look around. */
const FACE_BOX = { x0: 5.5, y0: 5.5, x1: 18.5, y1: 18.5 };


const polyPath = (poly: readonly V2[]) => poly.map(([x, y], i) => `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`).join('') + 'Z';

function overlapsFace(poly: readonly V2[]) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return Math.max(...xs) > FACE_BOX.x0 && Math.min(...xs) < FACE_BOX.x1 && Math.max(...ys) > FACE_BOX.y0 && Math.min(...ys) < FACE_BOX.y1;
}

/** A point well inside a convex polygon (the centroid works). */
const inside = (poly: readonly V2[]): V2 => centroid(poly);

function contains(poly: readonly V2[], p: V2) {
  const sign = Math.sign(area(poly));
  return poly.every((a, i) => cross2(a, poly[(i + 1) % poly.length]!, p) * sign >= -1e-9);
}

const flatOf = (m: Mat, p: V2): V2 => {
  const [x, y] = apply(m, p[0], p[1], 0);
  return [x, y];
};

const cache = new Map<PoseName, Folded>();

/** Cut and stack a pose. Cached: poses are fixed data (the buddy lab can swap one with `defineModel`). */
export function build(name: PoseName): Folded {
  const hit = cache.get(name);
  if (hit) return hit;
  const out = buildDef(poseDef(name), name);
  cache.set(name, out);
  return out;
}



/** Cut and stack any definition without registering it, so a draft can be played or drawn on its own. */
export function buildDef(def: PoseDef, name: PoseName = 'flat'): Folded {
  if (def.sculpt) {
    const made = buildSculpt(def.sculpt);
    return grouped({
      name,
      def,
      panel: -1,
      sculpt: made,
      facets: made.panels.map((loop, i) => {
        const poly = loop.map((v) => [made.flat[v]![0], made.flat[v]![1]] as V2);
        // The face is printed on whatever panels cover it while the note lies flat; it is gone before the first fold is well under way.
        return { poly, moves: [], face: overlapsFace(poly), d: made.paths[i]! };
      }),
      // One step per stage: its angle is how far the stage has gone (0 to 1), so the player eases it like a fold.
      steps: made.ops.map((_, i) => ({ ref: 0, a: [0, 0, 0], b: [0, 0, 0], angle: 1, flat: !made.pop[i], linear: true, group: i })),
      lift: [],
    });
  }
  const s = SHEET;
  const square: V2[] = [[s.x, s.y], [s.x + s.size, s.y], [s.x + s.size, s.y + s.size], [s.x, s.y + s.size]];
  // Each facet's map from the unfolded sheet to where it lies with the flat folds made.
  let facets: { poly: V2[]; moves: boolean[]; at: Mat; layer: number }[] = [{ poly: square, moves: [], at: ID, layer: 0 }];
  const steps: Step[] = [];
  // The crease's facet is cut again by later folds; any piece of it will do, found once cutting ends.
  const refAt: V2[] = [];
  const cuts = cutsOf(def.creases);
  const n = cuts.length;

  for (let k = 0; k < n; k++) {
    const c = cuts[k]!;
    const A = toSheet(c.from);
    const B = toSheet(c.to);
    const T = toSheet(c.toward);
    const side = Math.sign(cross2(A, B, T));
    const next: typeof facets = [];
    const zone = c.within?.map(toSheet);
    // A fold across part of the sheet needs the paper cut along the part's edges first, in the layout it lies in now.
    if (zone) {
      for (const [i, a] of zone.entries()) {
        const b = zone[(i + 1) % zone.length]!;
        facets = facets.flatMap((f) => {
          const back = invert(f.at);
          return split(f.poly, flatOf(back, a), flatOf(back, b)).filter((p) => p.length).map((poly) => ({ ...f, poly }));
        });
      }
    }
    const inZone = (poly: V2[], at: Mat) => !zone || contains(zone, flatOf(at, centroid(poly)));
    const layer = typeof c.only === 'object' ? c.only.map(toSheet) : null;
    const eligible = (f: { poly: V2[] }) => {
      const centre = centroid(f.poly);
      return layer ? contains(layer, centre) : !c.only || (c.only === 'left' ? centre[0] < 12 : centre[0] > 12);
    };
    for (const f of facets) {
      if (!eligible(f)) {
        next.push({ ...f, moves: [...f.moves, false] });
        continue;
      }
      const back = invert(f.at);
      const pieces = split(f.poly, flatOf(back, A), flatOf(back, B));
      for (const poly of pieces) {
        if (!poly.length) continue;
        const where = Math.sign(cross2(A, B, flatOf(f.at, centroid(poly))));
        next.push({ poly, moves: [...f.moves, where === side && inZone(poly, f.at)], at: f.at, layer: f.layer });
      }
    }
    facets = next;

    // The facet that carries the crease: one that stays put with an edge on the line,
    // moved by as few earlier folds as possible (the bottom of the stack).
    const onLine = (f: (typeof facets)[number]) => {
      const flat = f.poly.map((p) => flatOf(f.at, p));
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      return flat.some((p, i) => {
        const q = flat[(i + 1) % flat.length]!;
        return Math.abs(cross2(A, B, p)) / len < 1e-6 && Math.abs(cross2(A, B, q)) / len < 1e-6;
      });
    };
    const score = (f: (typeof facets)[number]) => f.moves.filter(Boolean).length * 1000 - Math.abs(area(f.poly));
    let ref = -1;
    // A fold across part of the sheet hinges on a facet that has moved just as its flap has (through every earlier open fold), wherever it lies.
    const first = facets.find((f) => f.moves[k]);
    const kin = (f: (typeof facets)[number]) => !first || steps.every((st, j) => st.flat || (st.soft && !st.angle) || f.moves[j] === first.moves[j]);
    // A layer opened again whole, back over the crease that folded it, leaves none of itself behind: it hinges on the paper it lay on.
    const whole = !c.within && facets.every((f) => f.moves[k] || !eligible(f));
    for (const [i, f] of facets.entries()) {
      if (f.moves[k] || (c.within ? !kin(f) : !whole && !eligible(f))) continue;
      if (ref < 0 || (onLine(f) && !onLine(facets[ref]!)) || (onLine(f) === onLine(facets[ref]!) && score(f) < score(facets[ref]!))) ref = i;
    }
    if (ref < 0) throw new Error(`${name}: crease ${k} moves the whole sheet`);
    const held = facets[ref]!;

    // Orient the crease so that a positive turn brings the flap towards the face of the paper it hinges on.
    const movers = facets.filter((f) => f.moves[k]);
    if (!movers.length) throw new Error(`${name}: crease ${k} moves nothing`);
    const towards = held.at[8]! >= 0 ? 1 : -1;
    const [a, b] = Math.sign(cross2(A, B, T)) * towards > 0 ? [A, B] : [B, A];
    const back = invert(held.at);
    const pa = apply(back, a[0], a[1], 0);
    const pb = apply(back, b[0], b[1], 0);
    const soft = !!c.bend?.s;
    const flat = !soft && Math.abs(c.angle) >= 179.5;
    const group = c.with && k > 0 ? steps[k - 1]!.group : k;
    steps.push({ ref, a: pa, b: pb, angle: c.angle, flat, group, ...(c.bend && { bend: c.bend }), ...(soft && { soft }) });
    refAt.push(inside(held.poly));

    if (flat) {
      // Lay the flap flat: it lands on top of everything on the side it turned to, its own layers reversed.
      const turn = about([a[0], a[1], 0], [b[0], b[1], 0], c.angle);
      const stack = facets.map((f) => f.layer);
      const idx = facets.flatMap((f, i) => (f.moves[k] ? [i] : []));
      landFlap(stack, idx, Math.sign(c.angle) * towards);
      for (const i of idx) {
        const f = facets[i]!;
        f.at = compose(turn, f.at);
        f.layer = stack[i]!;
      }
    }
  }
  for (const [k, st] of steps.entries()) {
    const p = refAt[k]!;
    st.ref = facets.findIndex((f) => contains(f.poly, p));
    if (st.ref < 0) throw new Error(`${name}: lost the facet under crease ${k}`);
  }

  // How the layers stack after each number of completed folds, replayed on the final facets.
  const lift = Array.from({ length: n + 1 }, () => new Array<number>(facets.length).fill(0));
  {
    const at = facets.map(() => ID);
    const layer = facets.map(() => 0);
    const record = (k: number) => facets.forEach((_, i) => (lift[k]![i] = layer[i]! * LAYER * Math.sign(at[i]![8]!)));
    for (let k = 0; k < n; k++) {
      record(k);
      const st = steps[k]!;
      if (!st.flat) continue;
      const held = at[st.ref]!;
      const A3 = apply(held, ...st.a);
      const B3 = apply(held, ...st.b);
      const turn = about(A3, B3, st.angle);
      const towards = held[8]! >= 0 ? 1 : -1;
      const idx = facets.flatMap((f, i) => (f.moves[k] ? [i] : []));
      landFlap(layer, idx, Math.sign(st.angle) * towards);
      for (const i of idx) at[i] = compose(turn, at[i]!);
    }
    record(n);
  }

  const spot = toSheet([0.5, 0.5]);
  const panel = Math.max(0, facets.findIndex((f) => contains(f.poly, spot)));
  return grouped({
    name,
    def,
    panel,
    facets: facets.map((f) => ({ poly: f.poly, moves: f.moves, face: overlapsFace(f.poly), d: polyPath(f.poly) })),
    steps,
    lift,
  });
}

// ---- Playing folds ---------------------------------------------------------------------

/** How the eased progress of one fold maps to its angle: flat folds never overshoot (paper can't pass through itself). */
const easeFold = (st: Step, t: number) => (st.linear ? t : st.flat ? crease(t) : ease(EASE.fold, t));

/** The angle of a fold `t` of the way through its time. */
function angleOf(st: Step, t: number): number {
  const b = st.bend;
  if (!b) return st.angle * easeFold(st, t);
  if (t >= 1) return st.angle;
  // A flap to be pressed flat is over before it is down: the last of its time goes on closing the bend.
  const pressed = Math.abs(b.total) >= 179.5;
  const over = pressed ? ease(EASE.smooth, clamp(t / 0.8, 0, 1)) : ease(EASE.curl, t);
  return b.total * over * shareOf(b, t);
}

/** Whether the paper only curls at a line, however far: it is never pressed, so it shows no crease. */
const bends = (st: Step) => !!st.soft || !!st.bend?.rest;

/** The longest tick (seconds) a fold is played in. */
const TICK = 1 / 120;
/** Seconds a celebration takes to open again. */
export const EXIT = 0.46;
/** Paper opens this much faster than it folds (let go of a corner and it springs back), but no faster than `SNAP` seconds. */
const SPRING = 1.6;
const SNAP = 0.35;
/** Seconds a model takes to fold, its folds overlapping. */
const lasts = (pace: readonly number[], lead: readonly number[]) => pace.reduce((sum, p, g) => sum + (g + 1 < pace.length ? p * lead[g + 1]! : p), 0);

/** How many paces each group of folds takes (a sculpture's many-hinge step plays longer than a lone fold). */
export const groupStretch = (name: PoseName): number[] => build(name).stretch;

/** The folds of a model grouped as they play: each inner list folds together, the lists run in order. */
export const foldGroups = (name: PoseName): number[][] => build(name).groups;

/**
 * Moves the sheet between poses. `clock[k]` is how far fold k has gone, 0 to 1.
 * Changing the goal unfolds the current pose last fold first, swaps to the new one
 * when the sheet is flat, then folds it in order.
 */
export class FoldPlayer {
  current: PoseName;
  goal: PoseName;
  clock: number[];
  /** Called when a fold (or group of folds) finishes, with the direction it went. */
  onSettle?: (dir: 1 | -1) => void;
  /**
   * What a sheet lying flat must wait for. The buddy has beats of its own between two folds (the pad squares up, the
   * note turns over): `recut` keeps the sheet as it is cut now, `start` keeps the first fold from starting.
   */
  hold = { recut: false, start: false };

  constructor(pose: PoseName = 'flat') {
    this.current = this.goal = pose;
    this.clock = build(pose).steps.map(() => 1);
  }

  /** Jump straight to a pose, fully folded. */
  snap(pose: PoseName) {
    this.current = this.goal = pose;
    this.clock = build(pose).steps.map(() => 1);
  }

  /** Start from a pose folded `amount` of the way, then play to the goal. */
  from(pose: PoseName, amount = 1) {
    this.current = pose;
    this.clock = build(pose).steps.map(() => amount);
  }

  set(pose: PoseName) {
    this.goal = pose;
  }

  /** Hold `pose` at `t` of the way through its folds (0 flat, 1 done), for scrubbing. Folds in a group move together. */
  scrub(pose: PoseName, t: number) {
    const { groups } = build(pose);
    this.current = this.goal = pose;
    this.clock = build(pose).steps.map(() => 0);
    const x = clamp(t, 0, 1) * groups.length;
    for (const [gi, g] of groups.entries()) for (const i of g) this.clock[i] = clamp(x - gi, 0, 1);
  }

  /** Whether the clock still has a time for each fold: not once `defineModel` has given the pose more or fewer. */
  get fits() {
    return this.clock.length === build(this.current).steps.length;
  }

  get resting() {
    return this.current === this.goal && this.clock.every((c) => c >= 1);
  }

  step(dt: number, speed = 1) {
    let left = dt;
    while (left > 1e-6) {
      // Short ticks: where one fold hands over to the next does not depend on the frame rate.
      const tick = Math.min(left, TICK);
      left -= tick;
      if (!this.tick(tick * speed)) return;
    }
  }

  /** Play a moment. False once there is nothing to do. */
  private tick(dt: number): boolean {
    if (this.current !== this.goal && this.clock.every((c) => c <= 0)) {
      if (this.hold.recut) return false;
      this.current = this.goal;
      this.clock = build(this.goal).steps.map(() => 0);
    }
    const folded = build(this.current);
    const { groups, lead } = folded;
    const pace = groups.map((_, g) => (folded.def.pace ?? 0.32) * folded.stretch[g]!);
    const now = groups.map((g) => this.clock[g[0]!]!);
    const back = this.current !== this.goal;
    if (!back && now.every((c) => c >= 1)) return false;
    // A sheet lying flat waits here too: it may have been on its way to another model, with the pad already put away
    // for it, when it was asked for this one again.
    if (!back && this.hold.start && now.every((c) => c <= 0)) return false;
    // A celebration opens the way it was folded, only quickly.
    const whole = lasts(pace, lead);
    const rush = !back ? 1 : folded.def.exit && !poseDef(this.goal).faceless ? Math.max(1, whole / EXIT) : clamp(whole / SNAP, 1, SPRING);
    for (const [g, span] of groups.entries()) {
      if (back) {
        // The folds played backwards: this one opens when the next has opened as far as it had gone when this one landed.
        const next = g + 1 < groups.length ? Math.min(1, ((1 - lead[g + 1]!) * pace[g]!) / pace[g + 1]!) : 1;
        if (now[g]! <= 0 || (g + 1 < groups.length && now[g + 1]! > next + 1e-9)) continue;
      } else if (now[g]! >= 1 || (g > 0 && now[g - 1]! < lead[g]! - 1e-9)) continue;
      const to = clamp(now[g]! + ((back ? -rush : 1) * dt) / pace[g]!, 0, 1);
      for (const i of span) this.clock[i] = to < 1e-9 ? 0 : to > 1 - 1e-9 ? 1 : to;
      if (this.clock[span[0]!] === (back ? 0 : 1)) this.onSettle?.(back ? -1 : 1);
    }
    return true;
  }

  /** The angle of each fold now, in degrees. */
  angles(): number[] {
    const f = build(this.current);
    return f.steps.map((s, i) => angleOf(s, this.clock[i]!));
  }

  /** How far the pose has come, 0 (flat) to 1, eased: it drives the turn towards the pose's view. */
  amount(): number {
    const { steps } = build(this.current);
    const c = this.clock.filter((_, i) => !steps[i]!.soft);
    if (!c.length) return 0;
    return ease(EASE.smooth, c.reduce((a, b) => a + b, 0) / c.length);
  }
}

// ---- Drawing ---------------------------------------------------------------------------

/** One facet as drawn: its outline in sheet space and the affine map that puts it on screen. */
export interface Piece {
  facet: number;
  /** Its outline on screen. */
  points: V2[];
  /** matrix(a b c d e f) from sheet space to the buddy's 24-unit space, for what is printed on it. */
  m: [number, number, number, number, number, number];
  /** Which side faces you. */
  front: boolean;
  /** Light on it, -1 (dark) .. 1 (bright); 0 is the paper lying flat. */
  light: number;
  /** Depth, for sorting. */
  z: number;
  /**
   * Folded models: per edge (point i to i+1), how strongly a crease shows there, 0 to 1. The sheet's own edge is 1;
   * a crease grows as its own fold goes and stays once made. Absent (the note and its faced poses): every edge shows.
   */
  seams?: number[];
  /** With `seams`: the strongest crease inside the sheet, 0 while it still lies flat. */
  ink?: number;
  /** Strips of paper across hinges whose two sides were lifted apart (sculptures), so the page never shows through. */
  bridges?: V2[][];
  /** The shadows other panels throw on this one. */
  shade?: Shade;
  /** Edges of the layers lying just beneath this one, pressed through it. Shared with the cache too. */
  ridges?: Ridge[];
}

/** For each facet edge of a crease model: the facet across it (-1 on the sheet's own edge) and the folds that bend the paper there. */
const borders = new WeakMap<Folded, { other: number; folds: number[] }[][]>();
function bordersOf(folded: Folded) {
  const hit = borders.get(folded);
  if (hit) return hit;
  const { facets } = folded;
  const out = facets.map((f, i) =>
    f.poly.map((p, e) => {
      const q = f.poly[(e + 1) % f.poly.length]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const along = (r: V2) => ((r[0] - p[0]) * (q[0] - p[0]) + (r[1] - p[1]) * (q[1] - p[1])) / (len * len);
      const edge = { other: -1, folds: [] as number[] };
      for (const [j, g] of facets.entries()) {
        if (j === i) continue;
        // A neighbour shares a stretch of this edge (cuts made in stacked layers need not end at the same corners).
        const touches = g.poly.some((r, k) => {
          const t = g.poly[(k + 1) % g.poly.length]!;
          if (Math.abs(cross2(p, q, r)) / len > 1e-4 || Math.abs(cross2(p, q, t)) / len > 1e-4) return false;
          const [u, v] = [along(r), along(t)];
          return (Math.min(1, Math.max(u, v)) - Math.max(0, Math.min(u, v))) * len > 0.02;
        });
        if (!touches) continue;
        if (edge.other < 0) edge.other = j;
        for (const k of folded.steps.keys()) if (f.moves[k] !== g.moves[k] && !edge.folds.includes(k)) edge.folds.push(k);
      }
      return edge;
    }),
  );
  borders.set(folded, out);
  return out;
}

/** One stretch of the sheet's own edge: the facet it belongs to, which of that facet's edges it is, and whether it runs backwards along the perimeter. */
export interface RimEdge {
  facet: number;
  edge: number;
  back: boolean;
}
const rims = new WeakMap<Folded, RimEdge[]>();
/**
 * The sheet's own edge as one loop: every facet edge that lies on the square's boundary, in order round it from the
 * top-left corner. However the sheet is cut, its edge is one line of paper, and whoever draws the note's outline
 * while a model lies flat (or nearly) draws it as that one line, not once per panel.
 */
export function rimOf(folded: Folded): RimEdge[] {
  const hit = rims.get(folded);
  if (hit) return hit;
  const [x0, y0, x1, y1] = [SHEET.x, SHEET.y, SHEET.x + SHEET.size, SHEET.y + SHEET.size];
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
  /** How far round the perimeter a point on side `side` is (top, right, bottom, left; clockwise on screen). */
  const along = (side: number, [x, y]: V2) => side * SHEET.size + (side === 0 ? x - x0 : side === 1 ? y - y0 : side === 2 ? x1 - x : y1 - y);
  const found: (RimEdge & { from: number })[] = [];
  for (const [i, f] of folded.facets.entries()) {
    for (const [e, p] of f.poly.entries()) {
      const q = f.poly[(e + 1) % f.poly.length]!;
      const side = near(p[1], y0) && near(q[1], y0) ? 0 : near(p[0], x1) && near(q[0], x1) ? 1 : near(p[1], y1) && near(q[1], y1) ? 2 : near(p[0], x0) && near(q[0], x0) ? 3 : -1;
      if (side < 0) continue;
      const [a, b] = [along(side, p), along(side, q)];
      found.push({ facet: i, edge: e, back: a > b, from: Math.min(a, b) });
    }
  }
  const out = found.sort((a, b) => a.from - b.from).map(({ facet, edge, back }) => ({ facet, edge, back }));
  rims.set(folded, out);
  return out;
}

/**
 * For each edge of each facet of a model folded along straight creases: whether it is a cut inside the sheet (true)
 * or the sheet's own edge (false).
 */
export const cutsIn = (folded: Folded): boolean[][] => bordersOf(folded).map((row) => row.map((edge) => edge.other >= 0));

/** For each edge of each facet: the facet across it if the paper only bends there (a rolled fold), so that no line belongs on it; -1 for any other edge. */
export const bendsIn = (folded: Folded): number[][] =>
  bordersOf(folded).map((row) => row.map((edge) => (edge.folds.length > 0 && edge.folds.every((k) => bends(folded.steps[k]!)) ? edge.other : -1)));

/** The affine map taking a flat panel to where it is drawn, from the three of its corners that span the most. */
function affineOf(flat: readonly V2[], drawn: readonly V2[]): Piece['m'] {
  let best: [number, number, number] = [0, 1, 2];
  let widest = -1;
  for (let i = 0; i < flat.length; i++) {
    for (let j = i + 1; j < flat.length; j++) {
      for (let k = j + 1; k < flat.length; k++) {
        const a = Math.abs(cross2(flat[i]!, flat[j]!, flat[k]!));
        if (a > widest) [widest, best] = [a, [i, j, k]];
      }
    }
  }
  const [p0, p1, p2] = best.map((i) => flat[i]!) as [V2, V2, V2];
  const [q0, q1, q2] = best.map((i) => drawn[i]!) as [V2, V2, V2];
  const det = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
  if (Math.abs(det) < 1e-9) return [1, 0, 0, 1, 0, 0];
  // Solve q = M p + t from the two edge vectors.
  const a = ((q1[0] - q0[0]) * (p2[1] - p0[1]) - (q2[0] - q0[0]) * (p1[1] - p0[1])) / det;
  const c = ((q2[0] - q0[0]) * (p1[0] - p0[0]) - (q1[0] - q0[0]) * (p2[0] - p0[0])) / det;
  const b = ((q1[1] - q0[1]) * (p2[1] - p0[1]) - (q2[1] - q0[1]) * (p1[1] - p0[1])) / det;
  const d = ((q2[1] - q0[1]) * (p1[0] - p0[0]) - (q1[1] - q0[1]) * (p2[0] - p0[0])) / det;
  return [a, b, c, d, q0[0] - a * p0[0] - c * p0[1], q0[1] - b * p0[0] - d * p0[1]];
}

/**
 * Every facet of `folded` with its fold `angles` applied and the pose's view mixed
 * in by `weight`, back to front. `turn` swings the whole of it about its upright middle, in degrees; `flap` beats a
 * sculpture's wings (its last step) by that share of their fold.
 */
export function render(folded: Folded, angles: readonly number[], weight: number, depth = true, turn = 0, flap = 0): Piece[] {
  if (folded.sculpt) {
    const sculpt = folded.sculpt;
    const result = renderSculpt(sculpt, angles, depth, turn, flap).map((p) => ({ facet: p.panel, points: p.points, m: affineOf(folded.facets[p.panel]!.poly, p.points), front: p.front, light: p.light, z: p.z, seams: p.seams, ink: p.ink, bridges: p.bridges, shade: p.shade, ridges: p.ridges }));
    return result;
  }
  const { facets, steps, def, lift } = folded;
  // Each layer moves to its place in the stack as the fold that carries it goes, and has it by the time the flap
  // stands edge-on: nothing jumps, and the layers never swap order as the flap lands.
  let lifts = lift[0]!;
  for (const [k, st] of steps.entries()) {
    if (!st.flat) continue;
    // A rolled flap is over when all its lines together are, though its crease has hardly bent.
    const gone = st.bend ? steps.reduce((sum, o, j) => (o.bend?.all === st.bend!.all ? sum + (angles[j] ?? 0) : sum), 0) : (angles[k] ?? 0);
    const f = clamp((2 * Math.abs(gone)) / Math.abs(st.angle), 0, 1);
    if (f <= 0) continue;
    const to = lift[k + 1]!;
    lifts = lifts.map((x, i) => lerp(x, to[i]!, f));
  }

  // A flap that stands open turns about its crease where that layer lies in the stack: about the sheet's own plane the
  // top layers would swing down through the ones beneath them. One pressed flat has its new place in `lifts` already.
  const at = facets.map(() => ID);
  for (const [k, st] of steps.entries()) {
    const deg = angles[k] ?? 0;
    if (Math.abs(deg) < 1e-4) continue;
    const held = at[st.ref]!;
    const up = st.flat ? 0 : lifts[st.ref]!;
    const turn = about(apply(held, st.a[0], st.a[1], up), apply(held, st.b[0], st.b[1], up), deg);
    for (const [i, f] of facets.entries()) if (f.moves[k]) at[i] = compose(turn, at[i]!);
  }

  // A folded model (no face) is drawn like the sculptures: its creases as lines that grow with their own folds.
  const edges = def.faceless ? bordersOf(folded) : null;
  const seams = edges?.map((row) => row.map((edge) => (edge.other < 0 ? 1 : Math.max(0, ...edge.folds.map((k) => (bends(steps[k]!) ? 0 : creaseOfBend(angles[k] ?? 0, steps[k]!.angle)))))));
  const ink = edges && seams ? Math.max(0, ...edges.flatMap((row, i) => row.map((edge, e) => (edge.other < 0 ? 0 : seams[i]![e]!)))) : 0;

  const w = clamp(weight, 0, 1.2);
  const v = def.view;
  // The sheet is turned on the table (`pre`) with its first fold, as you would turn it to work on its corner; what is
  // left of the view, which is how the finished model stands, comes with the folds as a whole.
  const first = steps[0] ? clamp((angles[0] ?? 0) / steps[0].angle, 0, 1) : 0;
  let view = euler({ rx: v.rx * w, ry: v.ry * w, rz: v.rz * w, x: v.x * w, y: v.y * w, s: lerp(1, v.s, w), pre: (v.pre ?? 0) * first }, 12, 12);
  if (v.tilt) {
    const t = (v.tilt.axis * Math.PI) / 180;
    view = compose(view, about([12, 12, 0], [12 + Math.cos(t), 12 + Math.sin(t), 0], v.tilt.by * w));
  }
  // A model with no face is kept in the middle of its place as its paper shrinks towards one side.
  if (def.faceless) {
    const seen = facets.flatMap((f, i) => f.poly.map(([x, y]) => apply(compose(view, at[i]!), x, y, 0)));
    const middle = (k: 0 | 1) => (Math.min(...seen.map((q) => q[k])) + Math.max(...seen.map((q) => q[k]))) / 2;
    view = compose([1, 0, 0, 0, 1, 0, 0, 0, 1, 12 - middle(0) + v.x * w, 12 - middle(1) + v.y * w, 0], view);
  }
  if (turn) view = compose(about([12, 12, 0], [12, 13, 0], turn), view);

  const pieces: Piece[] = [];
  const info: { p: Piece; n: V3; c: V3; pts: V3[] }[] = [];
  for (const [i, f] of facets.entries()) {
    const m = compose(view, at[i]!);
    const up = lifts[i]!;
    const project = (x: number, y: number): V2 => {
      const [px, py, pz] = apply(m, x, y, up);
      const k = EYE / (EYE - pz);
      return [12 + (px - 12) * k, 12 + (py - 12) * k];
    };
    const c = centroid(f.poly);
    const centre = apply(m, c[0], c[1], up);
    const [ox, oy] = project(c[0], c[1]);
    const [xx, xy] = project(c[0] + 1, c[1]);
    const [yx, yy] = project(c[0], c[1] + 1);
    const a = xx - ox, b = xy - oy, cc = yx - ox, d = yy - oy;
    // The affine map closest to the projection at the facet's centre: p -> o + M (p - c).
    const e = ox - a * c[0] - cc * c[1];
    const ff = oy - b * c[0] - d * c[1];
    const n: V3 = [m[2]!, m[5]!, m[8]!];
    const front = facesYou(n, centre);
    const piece: Piece = { facet: i, points: f.poly.map(([x, y]) => project(x, y)), m: [a, b, cc, d, e, ff], front, light: lightOn(n, front), z: centre[2], ...(seams ? { seams: seams[i]!, ink } : {}) };
    pieces.push(piece);
    info.push({ p: piece, n, c: centre, pts: f.poly.map(([x, y]) => apply(m, x, y, up)) });
  }

  const sheets = info.map((x) => ({ pts: x.pts, n: x.n, screen: x.p.points, c: x.c, seams: x.p.seams }));
  const order = paintOrder(sheets);
  const shades = depth ? shadesOf(sheets, order) : null;
  const ridges = depth && edges && seams ? ridgesOf(sheets, seams, edges.map((row) => row.map((edge) => edge.other))) : null;
  for (const [i, x] of info.entries()) {
    if (shades) x.p.shade = shades[i]!;
    if (ridges) x.p.ridges = ridges[i]!;
  }
  const result = order.map((i) => info[i]!.p);
  return result;
}
