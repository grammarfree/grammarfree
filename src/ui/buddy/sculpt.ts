/*
  Sculptures: paper folded into a model that needs more than straight creases.

  A crane has petal folds and reverse folds, which a single straight crease cannot
  make. A sculpture is instead a crease pattern cut into panels that share their
  corner vertices, so the paper can never come apart. Each step turns a set of
  vertices about a line through two other vertices, as a real fold does, and a
  later step uses the positions the earlier ones left, so folds chain. Flat steps
  (180 degrees) stack their layers in order; the rest is drawn by depth.

  Nothing here touches the DOM.
*/

import { doubleArea, about, apply, compose, euler, SHEET, EYE, facesYou, lightOn, LAYER, landFlap, type V3, type ViewTurn } from './mat';
import { paintOrder, ridgesOf, shadesOf, type Ridge, type Shade } from './layers';
import { clamp, crease, ease, EASE, lerp, settle, type Ease } from './motion';
import { n2 as r2 } from './format';

type V2 = readonly [number, number];

/** The sheet in the buddy's 24-unit space: a 17-unit square. */


/** One turn of a group of vertices about a crease. */
export interface SculptOp {
  /** The vertices that move: names, or a test on the vertex's place in the flat sheet (0..1). The crease's own vertices never move. */
  set: readonly string[] | ((u: number, v: number) => boolean);
  /** The crease: two vertices, wherever they lie after the earlier steps. */
  axis: readonly [string, string];
  /** Degrees, 180 for a flat fold. Positive brings the flap towards the viewer, negative takes it away. */
  angle: number;
  /** A flat fold lands on top of (or under) everything by default; this puts it just above or below the named panels instead, between layers. */
  land?: { above: readonly string[] } | { below: readonly string[] };
  /** Each panel's layer once this is done (0 at the bottom), for a pile the rule above can't work out. The buddy lab's recipes write it. */
  stack?: Readonly<Record<string, number>>;
}

/**
 * Paper that is shaped rather than folded along one line (a boat's hull opening, a helmet's dome rising):
 * each named vertex slides to a place in paper units (the sheet is 1 across, centred, x right, y up, z towards the viewer),
 * arching out of the sheet's plane on the way by `arc` of the distance it travels.
 */
export interface SculptShape {
  to: Readonly<Record<string, readonly [number, number, number]>>;
  arc?: number;
  /** Places on the way, evenly spaced in time, for paper that turns as it goes: a straight slide would shrink it. */
  via?: readonly Readonly<Record<string, readonly [number, number, number]>>[];
  /** The pile comes apart as it opens: its layers lie as they did after this many steps, no longer one stack. */
  loosen?: number;
  /** Each panel's layer once this is done, as in `SculptOp`. */
  stack?: Readonly<Record<string, number>>;
  /**
   * Vertices carried by the paper they lie on while it is shaped: each keeps its place relative to a crease (the first
   * two names) and the side of it the other names are on, so a flap folded flat stays flat on its panel as that panel tilts.
   */
  ride?: Readonly<Record<string, readonly string[]>>;
}

export interface SculptStep {
  /** What the step does, for the lab's step list. */
  note: string;
  ops: readonly (SculptOp | SculptShape)[];
  /** The step settles with a little overshoot (loose paper opening, not a crisp crease). Same as `ease: 'pop'`. */
  pop?: boolean;
  /** The curve each hinge of the step follows: a preset, or a CSS-style cubic-bezier. Default `'crease'`: a flap laid flat lands crisply, paper left standing settles. */
  ease?: StepEase;
  /** With the `'settle'` curve, which it asks for: 0 for none to 1 for the liveliest bounce. */
  bounce?: number;
  /** How long the step plays, in folds of the model's pace. Default 1: a quick pleat takes less, a big opening more. */
  time?: number;
  /** How the whole shape is turned to face you once the step is done. */
  view?: Partial<ViewTurn>;
}

/** A curve a step can name; a four-number bezier `[x1, y1, x2, y2]` is any other. The lab checks drafts (src/lab/validate.ts). */
export type NamedEase = 'crease' | 'settle' | 'linear' | 'in' | 'out' | 'inOut' | 'pop';
export type StepEase = NamedEase | Ease;

export interface SculptDef {
  /** Vertices in the flat sheet, 0..1, y down. */
  verts: Readonly<Record<string, V2>>;
  /** Panels as loops of vertex names (convex), by name. They must tile the square. */
  panels: Readonly<Record<string, readonly string[]>>;
  /**
   * Panels that stand for a flap of two layers folded front side out, the way a crane's wing is: they show the paper's
   * front on both faces, where a single layer would show its reverse from behind.
   */
  doubled?: readonly string[];
  steps: readonly SculptStep[];
}

/** A turn about a crease (`a`, `b`), or, with `to`, a slide of each vertex in `set` to its own place. */
interface BuiltOp {
  set: number[];
  a: number;
  b: number;
  angle: number;
  land?: SculptOp['land'];
  stack?: SculptOp['stack'];
  /** A flap folded flat turns about its crease where the crease lies in the pile: how high that is, and which way up each panel starts (0 for one it doesn't carry). */
  pivot?: { height: number; side: number[] };
  to?: V3[];
  arc?: number;
  via?: V3[][];
  loosen?: number;
  /** With `to`: vertices carried along, each with the crease (`a`, `b`) and the vertices on the side it rides (`side`). */
  ride?: { v: number; a: number; b: number; side: number[] }[];
}

const sub3 = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot3 = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
/** A frame on a crease: along it, across it towards `side` (the mean of those points), and out of that plane. */
function frameOn(a: V3, b: V3, side: readonly V3[]): [V3, V3, V3] {
  const u = norm(sub3(b, a));
  const mid: V3 = [0, 0, 0];
  for (const p of side) for (let k = 0; k < 3; k++) mid[k]! += p[k]! / side.length;
  const to = sub3(mid, a);
  const along = dot3(to, u);
  const w = norm([to[0] - along * u[0], to[1] - along * u[1], to[2] - along * u[2]]);
  return [u, w, [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]];
}

/** One beat of a step: hinges that fold together, in a window of the step's progress (0..1). */
export interface SculptBeat {
  /** Indices into the step's ops. */
  ops: number[];
  from: number;
  to: number;
}

/** A panel's edge: the panel across it (-1 on the sheet's own edge), and the first hinge that folds along it. */
export interface SculptEdge {
  other: number;
  crease: [step: number, op: number] | null;
}

export interface BuiltSculpt {
  names: string[];
  /** Each panel's vertices as indices, wound the way the flat sheet shows its front. */
  panels: number[][];
  /** Per panel, whether it shows the paper's front on both faces (`SculptDef.doubled`). */
  doubled: boolean[];
  /** Where each vertex lies in the flat sheet, in the buddy's 24-unit space. */
  flat: V3[];
  /** Per step, each op's moving vertices and crease. */
  ops: BuiltOp[][];
  pop: boolean[];
  /** Per step, the curve its hinges follow (see `stepCurve`). */
  curves: StepCurve[];
  /** The view after each step; entry 0 is the flat sheet's. */
  views: ViewTurn[];
  /** Per number of completed steps, each panel's lift along its normal so stacked layers draw in order. */
  lift: number[][];
  /** Per step and op, the lifts once that op is done (the lifts between two steps are `lift`). */
  liftOps: number[][][];
  /** The share of its lift a panel is drawn with: a model of many layers is made of thinner paper, so a leg twelve layers deep is still narrow from the side. */
  thin: number;
  /** Per step, the beats its ops play in, in order. Shape ops play over the whole step. */
  beats: SculptBeat[][];
  /** Per step, how many folds long it plays: a step of several beats takes longer than one hinge. */
  span: number[];
  /** Per panel, per edge (vertex i to i+1). */
  edges: SculptEdge[][];
  notes: string[];
  /** The panel path in the sheet's own space, for clipping. */
  paths: string[];
}

const FLAT_VIEW: ViewTurn = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 };

const sheetPoint = ([u, v]: V2): V3 => [SHEET.x + SHEET.size * u, SHEET.y + SHEET.size * v, 0];

const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** 1 for a normal on the pile's upper side, -1 for one below. Paper stood on edge (a box's wall) leans a hair, so the two faces of one wall never take the same side. */
export const upright = (n: V3) => (n[2] + 1e-4 * n[1] + 1e-5 * n[0] >= 0 ? 1 : -1);

/** A panel's normal by Newell's method: right for any polygon, flat or not. */
function normal(pts: readonly V3[]): V3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return norm([x, y, z]);
}


/** Turn the vertices of each op by `ts[i]` of its angle, in order, on top of `pos`. */
function turn(pos: V3[], ops: readonly BuiltOp[], ts: readonly number[]) {
  for (const [n, op] of ops.entries()) {
    const t = ts[n] ?? 0;
    if (op.set.length === 0 || t === 0) continue;
    if (op.to) {
      const start = op.set.map((i) => pos[i]!);
      // Where each rider sits on its crease before the paper moves.
      const held = (op.ride ?? []).map((r) => {
        const frame = frameOn(pos[r.a]!, pos[r.b]!, r.side.map((i) => pos[i]!));
        const d = sub3(pos[r.v]!, pos[r.a]!);
        return frame.map((axis) => dot3(d, axis));
      });
      for (const [k, i] of op.set.entries()) {
        const via = op.via ?? [];
        // Which stretch of the way it is on; past the end it carries on along the last one.
        const leg = Math.min(via.length, Math.floor(t * (via.length + 1)));
        const u = t * (via.length + 1) - leg;
        const a = leg ? via[leg - 1]![k]! : start[k]!;
        const b = leg < via.length ? via[leg]![k]! : op.to[k]!;
        const bulge = op.arc ? op.arc * Math.hypot(...sub3(op.to[k]!, start[k]!)) * Math.sin(Math.PI * t) : 0;
        pos[i] = [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u) + bulge];
      }
      for (const [k, r] of (op.ride ?? []).entries()) {
        const o = pos[r.a]!;
        const frame = frameOn(o, pos[r.b]!, r.side.map((i) => pos[i]!));
        const at = held[k]!;
        pos[r.v] = [0, 1, 2].map((c) => o[c]! + at[0]! * frame[0][c]! + at[1]! * frame[1][c]! + at[2]! * frame[2][c]!) as unknown as V3;
      }
      continue;
    }
    const m = about(pos[op.a]!, pos[op.b]!, op.angle * t);
    for (const i of op.set) pos[i] = apply(m, ...pos[i]!);
  }
}

function lineDistance(p: V3, a: V3, b: V3) {
  const d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  const v: V3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
  return Math.hypot(v[0] - t * d[0], v[1] - t * d[1], v[2] - t * d[2]);
}

/** How much of one hinge's window the next may already be using: a hand starts the next flap as the last lands. */
const OVERLAP = 0.15;
/** How long one hinge of a many-hinge step takes, as a share of a lone fold. */
const HINGE = 0.75;
/** Hinges ease in and out so a flap lands; a loose, popping step overshoots a little at its end. */

/** The least bend (degrees) that presses a crease in full: paper bent less than this across a line only shows it faintly. */
const SHARP = 22;
/** A fold that goes further than this (degrees) has pressed its crease in full by the time it is this far. */
const PRESSED = 90;
/**
 * How strongly a crease shows (0 to 1) across paper bent by `degrees`, on a hinge that bends `most` degrees at its
 * furthest. A crease grows with its own fold, over the first half of a flap laid flat and the whole of a shallow one,
 * so no line is drawn at full strength on paper that has barely moved.
 */
export function creaseOfBend(degrees: number, most: number = SHARP): number {
  const t = clamp(Math.abs(degrees) / clamp(Math.abs(most), SHARP, PRESSED), 0, 1);
  return t * t * (3 - 2 * t);
}
/** The bend (degrees) between two panels whose unit normals are `n` and `m`. */
const bendBetween = (n: V3, m: V3) => (Math.acos(clamp(n[0] * m[0] + n[1] * m[1] + n[2] * m[2], -1, 1)) * 180) / Math.PI;

/** How loosely paper left standing settles: it swings a little past its end and comes back. */
const BOUNCE = 0.75;
/** The bezier behind a named curve (a crease is pressed and settle is a spring, so they have none). */
export const EASE_CURVES: Record<Exclude<NamedEase, 'crease' | 'settle' | 'linear'>, Ease> = { in: EASE.in, out: EASE.out, inOut: EASE.smooth, pop: EASE.fold };

/** `t` in 0..1 to eased progress, 0 at the start and exactly 1 at the end; `flat` for a flap that lands on the paper. */
type StepCurve = (t: number, flat?: boolean) => number;
/** How a step's hinges progress. */
export function stepCurve(e: StepEase | undefined, pop: boolean, bounce?: number): StepCurve {
  const kind = e ?? (pop ? 'pop' : bounce === undefined ? 'crease' : 'settle');
  if (kind === 'crease') return (t, flat = true) => (flat ? crease(t) : settle(t, BOUNCE));
  if (kind === 'settle') return (t) => settle(t, bounce ?? BOUNCE);
  if (kind === 'linear') return (t) => clamp(t, 0, 1);
  const curve = typeof kind === 'string' ? EASE_CURVES[kind] : kind;
  return (t) => ease(curve, t);
}
/**
 * A fold that lays a flap flat (a half turn, or close to one) ends against the paper beneath it, so it can't swing past
 * its end: that would push the flap through the stack and show its back for a few frames. Where a curve overshoots
 * 1 the flap rebounds off the stack instead (opens again by as much as it overshot).
 */
const lands = (op: BuiltOp) => !op.to && Math.abs(op.angle) >= 150;

/**
 * The beats of a step, as a hand would fold it: each crease in turn, with the ops that fold the same crease
 * in stacked layers (their creases lie in one place, and neither moves the other's crease) played as one.
 * Shaping ops, which are not folds, play over the whole step.
 */
function planBeats(ops: readonly BuiltOp[], pos: readonly V3[]): { beats: SculptBeat[]; span: number } {
  const near = (u: number, v: number) => Math.hypot(pos[u]![0] - pos[v]![0], pos[u]![1] - pos[v]![1], pos[u]![2] - pos[v]![2]) < 1e-3;
  const stable = (j: number) => ops.every((o, i) => i === j || !(o.set.includes(ops[j]!.a) || o.set.includes(ops[j]!.b)));
  const same = (i: number, j: number) => {
    const [p, q] = [ops[i]!, ops[j]!];
    // A flap folded and opened again turns about one crease twice, one after the other.
    if (p.set.some((v) => q.set.includes(v))) return false;
    return Math.abs(Math.abs(p.angle) - Math.abs(q.angle)) < 0.5 && stable(i) && stable(j) && ((near(p.a, q.a) && near(p.b, q.b)) || (near(p.a, q.b) && near(p.b, q.a)));
  };
  const hinges: number[][] = [];
  const shapes: number[] = [];
  for (const [j, op] of ops.entries()) {
    if (op.to) shapes.push(j);
    else if (op.set.length) {
      const mate = hinges.find((g) => same(g[0]!, j));
      if (mate) mate.push(j);
      else hinges.push([j]);
    }
  }
  const n = hinges.length;
  const w = 1 / (1 + Math.max(0, n - 1) * (1 - OVERLAP));
  const beats: SculptBeat[] = hinges.map((g, i) => ({ ops: g, from: i * w * (1 - OVERLAP), to: i * w * (1 - OVERLAP) + w }));
  // A step with nothing to fold (the model is turned over) still takes its time.
  if (shapes.length || !n) beats.push({ ops: shapes, from: 0, to: 1 });
  // Each hinge of a longer step takes a little less than a lone fold does.
  return { beats, span: n > 1 ? HINGE / w : 1 };
}

const cache = new WeakMap<SculptDef, BuiltSculpt>();

export function buildSculpt(def: SculptDef): BuiltSculpt {
  const hit = cache.get(def);
  if (hit) return hit;
  const names = Object.keys(def.verts);
  const index = new Map(names.map((n, i) => [n, i]));
  const at = (n: string) => {
    const i = index.get(n);
    if (i === undefined) throw new Error(`sculpt: no vertex ${n}`);
    return i;
  };
  const flat = names.map((n) => sheetPoint(def.verts[n]!));
  const panelNames = Object.keys(def.panels);
  const panels = panelNames.map((key) => {
    const loop = def.panels[key]!;
    const ids = loop.map(at);
    // Wound so the flat sheet's front faces the viewer.
    return normal(ids.map((i) => flat[i]!))[2] >= 0 ? ids : ids.reverse();
  });

  const ops: BuiltOp[][] = def.steps.map((st) =>
    st.ops.map((op): BuiltOp => {
      if ('to' in op) {
        const keys = Object.keys(op.to);
        const placed = (places: SculptShape['to']) =>
          keys.map((k): V3 => {
            const p = places[k];
            if (!p) throw new Error(`sculpt: ${k} is missing from a place on the way`);
            return [SHEET.x + SHEET.size * (p[0] + 0.5), SHEET.y + SHEET.size * (0.5 - p[1]), SHEET.size * p[2]];
          });
        return { set: keys.map(at), a: 0, b: 0, angle: 0, to: placed(op.to), arc: op.arc, via: op.via?.map(placed), loosen: op.loosen, stack: op.stack, ride: Object.entries(op.ride ?? {}).map(([v, on]) => {
          if (on.length < 3) throw new Error(`sculpt: ${v} rides a crease (two vertices) and at least one vertex beside it`);
          return { v: at(v), a: at(on[0]!), b: at(on[1]!), side: on.slice(2).map(at) };
        }) };
      }
      const a = at(op.axis[0]);
      const b = at(op.axis[1]);
      const set =
        typeof op.set === 'function'
          ? names.flatMap((n, i) => (i !== a && i !== b && (op.set as (u: number, v: number) => boolean)(...def.verts[n]!) ? [i] : []))
          : op.set.map(at).filter((i) => i !== a && i !== b);
      return { set, a, b, angle: op.angle, land: op.land, stack: op.stack };
    }),
  );

  // Which panel borders which: an edge with one panel is the sheet's own edge.
  const owners = new Map<string, number[]>();
  const edgeKey = (u: number, v: number) => (u < v ? `${u}-${v}` : `${v}-${u}`);
  for (const [i, loop] of panels.entries()) {
    for (let e = 0; e < loop.length; e++) {
      const key = edgeKey(loop[e]!, loop[(e + 1) % loop.length]!);
      owners.set(key, [...(owners.get(key) ?? []), i]);
    }
  }
  const edges: SculptEdge[][] = panels.map((loop, i) =>
    loop.map((_, e) => {
      const pair = owners.get(edgeKey(loop[e]!, loop[(e + 1) % loop.length]!))!;
      return { other: pair.length === 2 ? pair[0] === i ? pair[1]! : pair[0]! : -1, crease: null };
    }),
  );

  // Stack the layers: replay the flat steps, each flap landing on top of (or under) everything.
  const rank = panels.map(() => 0);
  const pos = flat.map((p) => [...p] as V3);
  let deepest = 0;
  const snapshot = () =>
    panels.map((loop, i) => {
      const n = normal(loop.map((v) => pos[v]!));
      deepest = Math.max(deepest, Math.abs(rank[i]!));
      return rank[i]! * LAYER * upright(n);
    });
  const lift: number[][] = [snapshot()];
  const ranks = [[...rank]];
  const liftOps: number[][][] = [];
  const beats: SculptBeat[][] = [];
  const span: number[] = [];
  const panelAt = new Map(panelNames.map((n, i) => [n, i]));
  const gap = 0.3;
  const restack = (op: BuiltOp) => {
    for (const [n, layer] of Object.entries(op.stack ?? {})) {
      const i = panelAt.get(n);
      if (i === undefined) throw new Error(`sculpt: no panel ${n}`);
      rank[i] = layer;
    }
  };
  for (const [k, stepOps] of ops.entries()) {
    const plan = planBeats(stepOps, pos);
    beats.push(plan.beats);
    span.push(plan.span * (def.steps[k]!.time ?? 1));
    const after: number[][] = [];
    for (const [j, op] of stepOps.entries()) {
      if (op.to) {
        turn(pos, [op], [1]);
        if (op.loosen !== undefined) for (const [i, was] of (ranks[op.loosen] ?? []).entries()) rank[i] = was;
        restack(op);
        after.push(snapshot());
        continue;
      }
      // Make a positive angle bring the flap towards the viewer, whichever way round the crease was named.
      const far = op.set.reduce((best, i) => (lineDistance(pos[i]!, pos[op.a]!, pos[op.b]!) > lineDistance(pos[best]!, pos[op.a]!, pos[op.b]!) ? i : best), op.set[0] ?? 0);
      if (op.set.length) {
        const probe = pos[far]!;
        const quarter = apply(about(pos[op.a]!, pos[op.b]!, 90), ...probe);
        if (quarter[2] < probe[2] - 1e-9) [op.a, op.b] = [op.b, op.a];
      }
      const moving = new Set(op.set);
      const onLine = (v: number) => lineDistance(pos[v]!, pos[op.a]!, pos[op.b]!) < 1e-4;
      // The panels this fold carries: every corner off the crease is a moving one.
      const carried = panels.map((loop) => {
        const free = loop.filter((v) => !onLine(v));
        return free.length > 0 && free.every((v) => moving.has(v));
      });
      if (op.set.length) {
        // The crease is every panel edge along the line with a moving panel on one side only: these show once the fold starts.
        for (const [i, loop] of panels.entries()) {
          for (const [e, edge] of edges[i]!.entries()) {
            if (edge.crease || edge.other < 0 || carried[i] === carried[edge.other]) continue;
            if (onLine(loop[e]!) && onLine(loop[(e + 1) % loop.length]!)) edge.crease = [k, j];
          }
        }
      }
      if (Math.abs(Math.abs(op.angle) - 180) < 0.5) {
        const mover = carried.flatMap((c, i) => (c ? [i] : []));
        const lean = panels.map((loop) => normal(loop.map((v) => pos[v]!)));
        const held = mover.flatMap((i) => edges[i]!.flatMap((edge, e) => (edge.other >= 0 && !carried[edge.other] && onLine(panels[i]![e]!) && onLine(panels[i]![(e + 1) % panels[i]!.length]!) ? [edge.other] : [])));
        if (held.length && [...mover, ...held].every((i) => Math.abs(lean[i]![2]) > 0.9999)) {
          op.pivot = { height: (held.reduce((sum, i) => sum + rank[i]!, 0) / held.length) * LAYER, side: panels.map((_, i) => (carried[i] ? upright(lean[i]!) : 0)) };
        }
        if (mover.length) {
          const mine = mover.map((i) => rank[i]!);
          const [mlo, mhi] = [Math.min(...mine), Math.max(...mine)];
          const land = op.land;
          const refs = land ? ('above' in land ? land.above : land.below).map((n) => rank[panelAt.get(n) ?? -1] ?? 0) : [];
          if (land && 'above' in land) for (const i of mover) rank[i] = Math.max(...refs) + gap + 0.01 * (mhi - rank[i]!);
          else if (land) for (const i of mover) rank[i] = Math.min(...refs) - gap - 0.01 * (rank[i]! - mlo);
          // The flap goes over everything when it turns towards the viewer, under it when it turns away.
          else landFlap(rank, mover, op.angle);
        }
      }
      restack(op);
      turn(pos, [op], [1]);
      after.push(snapshot());
    }
    liftOps.push(after);
    lift.push(after[after.length - 1] ?? lift[k]!);
    ranks.push([...rank]);
  }

  let view = FLAT_VIEW;
  const views = [view, ...def.steps.map((st) => (view = { ...view, ...st.view }))];
  for (const n of def.doubled ?? []) if (!panelAt.has(n)) throw new Error(`sculpt: no panel ${n}`);
  const built: BuiltSculpt = {
    names,
    panels,
    doubled: panelNames.map((n) => !!def.doubled?.includes(n)),
    flat,
    ops,
    pop: def.steps.map((s) => !!s.pop),
    curves: def.steps.map((s) => stepCurve(s.ease, !!s.pop, s.bounce)),
    views,
    lift,
    liftOps,
    thin: Math.min(1, DEEPEST / Math.max(1, deepest)),
    beats,
    span,
    edges,
    notes: def.steps.map((s) => s.note),
    paths: panels.map((loop) => loop.map((v, i) => `${i ? 'L' : 'M'}${r2(flat[v]![0])} ${r2(flat[v]![1])}`).join('') + 'Z'),
  };
  cache.set(def, built);
  return built;
}

/**
 * How far each op has gone (0 to 1, a little over for a popping step) when step k is `progress[k]` of the way.
 * Progress is the step's time; each beat of the step eases over its own window of it.
 */
export function fractions(b: BuiltSculpt, progress: readonly number[]): number[][] {
  return b.ops.map((ops, k) => {
    const out = ops.map(() => 0);
    const p = clamp(progress[k] ?? 0, 0, 1);
    for (const beat of b.beats[k]!) {
      const u = clamp((p - beat.from) / (beat.to - beat.from), 0, 1);
      for (const j of beat.ops) {
        const flat = lands(ops[j]!);
        const f = b.curves[k]!(u, flat);
        out[j] = f > 1 && flat ? 2 - f : f;
      }
    }
    return out;
  });
}

/** Where every vertex is when step k has gone `progress[k]` of the way (0 to 1). Steps run in order. */
export function positions(b: BuiltSculpt, progress: readonly number[], frac = fractions(b, progress)): V3[] {
  const pos = b.flat.map((p) => [...p] as V3);
  for (const [k, ops] of b.ops.entries()) {
    if ((progress[k] ?? 0) <= 1e-6) break;
    turn(pos, ops, frac[k]!);
  }
  return pos;
}

/** How many layers of full thickness a model holds: with more than these, every layer is drawn thinner. */
const DEEPEST = 12;
/** The part of a flat fold, either side of edge-on, over which its layers move to their new places in the stack. */
const EDGE_ON = [0.44, 0.56] as const;
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Each panel's lift: a layer moves to its place as the fold that carries it goes, not all at once. `up` is along the
 * panel's own normal and `raise` straight up from the table. A flap high in the pile turns about its crease, which is up
 * there too: with the whole of its lift along its normal, a flap ten layers up slid sideways off its crease as it stood.
 */
function liftsAt(b: BuiltSculpt, progress: readonly number[], frac: readonly number[][]): { up: number[]; raise: number[] } {
  const raise = b.panels.map(() => 0);
  let cur = b.lift[0]!;
  for (let k = 0; k < b.ops.length; k++) {
    const p = progress[k] ?? 0;
    if (p <= 1e-6) break;
    if (p >= 1 - 1e-6) {
      cur = b.lift[k + 1]!;
      continue;
    }
    const next = [...cur];
    let before = b.lift[k]!;
    for (const [j, after] of b.liftOps[k]!.entries()) {
      // A flap laid flat changes its place in the stack as it stands edge-on, the one moment nothing of it shows:
      // layers that swing over together never swap on the way up, and none swaps as it settles.
      const f = lands(b.ops[k]![j]!) ? smooth(clamp((frac[k]![j]! - EDGE_ON[0]) / (EDGE_ON[1] - EDGE_ON[0]), 0, 1)) : clamp(frac[k]![j]!, 0, 1);
      for (let i = 0; i < next.length; i++) next[i]! += (after[i]! - before[i]!) * f;
      const pivot = b.ops[k]![j]!.pivot;
      if (pivot && frac[k]![j]! > 0 && frac[k]![j]! < 1) {
        for (const [i, side] of pivot.side.entries()) {
          if (!side) continue;
          raise[i]! += pivot.height;
          next[i]! -= pivot.height * side * (1 - 2 * f);
        }
      }
      before = after;
    }
    cur = next;
  }
  return { up: cur, raise };
}

/** One panel as drawn. */
export interface SculptPiece {
  panel: number;
  points: V2[];
  /**
   * Per edge (point i to i+1): how strongly a crease shows there, 0 to 1. The sheet's own edge is always 1; a cut
   * inside it grows as the paper bends across it and keeps the strength it reached (paper remembers a crease).
   * Cuts no fold has used yet stay at 0, invisible.
   */
  seams: number[];
  /** The strongest crease inside the sheet, 0 while it is still flat: how far the model has gone from a note to folded paper. */
  ink: number;
  /**
   * Strips of paper across the hinges where this panel and its neighbour were lifted apart, so the page never shows
   * through the crease between them. Painted in this panel's colour, under whatever lies above it.
   */
  bridges: V2[][];
  front: boolean;
  light: number;
  z: number;
  /** The shadows other panels throw on this one. */
  shade: Shade;
  /** Edges of the layers lying just beneath this panel, pressed through it. */
  ridges: Ridge[];
}

/** Samples of each step kept for crease memory. */
const MEMORY = 24;
interface CreaseMemory {
  /** Sample curves shared by edges that bend together. */
  curves: number[][];
  /** Index of the curve for each step, panel and edge. */
  steps: number[][][];
}
const memories = new WeakMap<BuiltSculpt, CreaseMemory>();

/**
 * Crease memory: for step k and sample s, the strongest each panel edge has been bent by the time step k is s/MEMORY
 * of the way (with the steps before it done). Folding back never lowers it within a step, so a crease that formed
 * while a flap swung over stays when the flap lies flat again, where the two panels are back in one plane. It is a
 * function of the step's progress alone, so scrubbing back and forth retraces it.
 */
export function memoryOf(b: BuiltSculpt): CreaseMemory {
  const hit = memories.get(b);
  if (hit) return hit;
  // The bend across every edge at every sample, first: how far each hinge goes sets how fast its crease grows.
  const bends = b.ops.map((_, k) =>
    Array.from({ length: MEMORY + 1 }, (_, s) => {
      const progress = b.ops.map((_, i) => (i < k ? 1 : i === k ? s / MEMORY : 0));
      const pos = positions(b, progress);
      const normals = b.panels.map((loop) => normal(loop.map((v) => pos[v]!)));
      return b.edges.map((row, i) => row.map((edge) => (edge.other < 0 ? 0 : bendBetween(normals[i]!, normals[edge.other]!))));
    }),
  );
  const most = b.edges.map((row, i) => row.map((_, e) => Math.max(0, ...bends.flatMap((step) => step.map((at) => at[i]![e]!)))));
  const table = bends.map((step) => {
    let best = b.edges.map((row) => row.map(() => 0));
    return step.map((at) => (best = b.edges.map((row, i) => row.map((edge, e) => (edge.other < 0 ? 1 : Math.max(best[i]![e]!, creaseOfBend(at[i]![e]!, most[i]![e]!)))))));
  });
  const curves: number[][] = [];
  const ids = new Map<string, number>();
  const steps = table.map(samples => b.edges.map((row, i) => row.map((_, e) => {
    const curve = samples.map(sample => sample[i]![e]!);
    const key = curve.join(',');
    const known = ids.get(key);
    if (known !== undefined) return known;
    ids.set(key, curves.length);
    return curves.push(curve) - 1;
  })));
  const memory = { curves, steps };
  memories.set(b, memory);
  return memory;
}

/** How strongly every panel edge is creased with each step `progress[k]` of the way: what it is bent now, or was. */
export function creasesAt(b: BuiltSculpt, progress: readonly number[]): number[][] {
  const { curves, steps } = memoryOf(b);
  const at = b.ops.map((_, k) => {
    const x = clamp(progress[k] ?? 0, 0, 1) * MEMORY;
    const lo = Math.min(MEMORY - 1, Math.floor(x));
    return [k, lo, x - lo] as const;
  });
  return b.edges.map((row, i) =>
    row.map((edge, e) => {
      if (edge.other < 0) return 1;
      let best = 0;
      for (const [k, lo, t] of at) {
        if ((progress[k] ?? 0) <= 1e-6) break;
        const curve = curves[steps[k]![i]![e]!]!;
        best = Math.max(best, lerp(curve[lo]!, curve[lo + 1]!, t));
      }
      return best;
    }),
  );
}

/** Lifting layers apart along their own normals can split a shared corner; further apart than this and a bridge is laid across. */
const GAP = 0.004;

/** The turn the whole shape has taken after `progress[k]` of each step. */
export function viewAt(b: BuiltSculpt, progress: readonly number[]): ViewTurn {
  let k = 0;
  while (k < b.ops.length && (progress[k] ?? 0) >= 1 - 1e-6) k++;
  const u = k < b.ops.length ? clamp(progress[k] ?? 0, 0, 1) : 0;
  // It turns with the folds of the step, a share for each, so it never drifts on its own.
  const beats = b.beats[k] ?? [];
  const t = beats.reduce((sum, beat) => sum + b.curves[k]!(clamp((u - beat.from) / (beat.to - beat.from), 0, 1)) / beats.length, 0);
  const from = b.views[k]!;
  const to = b.views[Math.min(k + 1, b.views.length - 1)]!;
  return {
    rx: lerp(from.rx, to.rx, t),
    ry: lerp(from.ry, to.ry, t),
    rz: lerp(from.rz, to.rz, t),
    pre: lerp(from.pre ?? 0, to.pre ?? 0, t),
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t),
    s: lerp(from.s, to.s, t),
    orbit: to.orbit ?? from.orbit,
  };
}

/** Where the eye sees a point. */
const seen = ([x, y, z]: V3): V2 => {
  const k = EYE / (EYE - z);
  return [12 + (x - 12) * k, 12 + (y - 12) * k];
};

/** Every panel with its steps applied, back to front. `flap` opens the last step further, or less, once it is folded. */
export function renderSculpt(b: BuiltSculpt, progress: readonly number[], depth = true, turned = 0, flap = 0): SculptPiece[] {
  const frac = fractions(b, progress);
  // A model that beats its wings moves its last fold on (or back) by a share of itself.
  if (flap) frac.push(frac.pop()!.map((f) => f * (1 + flap)));
  const pos = positions(b, progress, frac);
  const lifts = liftsAt(b, progress, frac);
  const stood = euler(viewAt(b, progress), 12, 12);
  const view = turned ? compose(about([12, 12, 0], [12, 13, 0], turned), stood) : stood;
  const normals = b.panels.map((loop) => normal(loop.map((v) => pos[v]!)));
  const creases = creasesAt(b, progress);
  const ink = Math.max(0, ...b.edges.flatMap((row, i) => row.map((edge, e) => (edge.other < 0 ? 0 : creases[i]![e]!))));

  const info = b.panels.map((loop, i) => {
    // Lift the layers apart along the panel's own normal, then turn the lot to face you.
    const raw = loop.map((v) => pos[v]!);
    const n0 = normals[i]!;
    const lifted = (share: number) => {
      const by = lifts.up[i]! * share;
      return raw.map((p) => apply(view, p[0] + n0[0] * by, p[1] + n0[1] * by, p[2] + n0[2] * by + lifts.raise[i]! * share));
    };
    // The full lift says what lies over what; what is drawn may be thinner.
    const placed = lifted(1);
    const drawn = b.thin < 1 ? lifted(b.thin) : placed;
    const n = normal(placed);
    const c: V3 = [0, 0, 0];
    for (const p of placed) for (let k = 0; k < 3; k++) c[k]! += p[k]! / placed.length;
    const facing = facesYou(n, c);
    const piece: SculptPiece = {
      panel: i,
      seams: creases[i]!,
      ink,
      bridges: [],
      points: drawn.map(seen),
      front: facing || b.doubled[i]!,
      light: lightOn(n, facing),
      z: c[2],
      shade: { wide: [], lit: 0 },
      ridges: [],
    };
    return { piece, n, c, placed, screen: drawn === placed ? piece.points : placed.map(seen) };
  });

  const sheets = info.map((x) => ({ pts: x.placed, n: x.n, screen: x.piece.points, c: x.c, seams: x.piece.seams }));
  const order = paintOrder(sheets.map((x, i) => ({ ...x, screen: info[i]!.screen })));
  bridge(b, info.map((x) => x.piece), new Map(order.map((panel, at) => [panel, at])));
  if (!depth) return order.map(i => info[i]!.piece);
  const shades = shadesOf(sheets, order);
  const ridges = ridgesOf(sheets, creases, b.edges.map((row) => row.map((edge) => edge.other)));
  for (const [i, x] of info.entries()) {
    x.piece.shade = shades[i]!;
    x.piece.ridges = ridges[i]!;
  }
  return order.map((i) => info[i]!.piece);
}


/**
 * Close every hinge whose two sides no longer meet: the strip between the two copies of the shared edge goes to the
 * panel painted first, so it sits beneath the layers over it and never covers one. Wound like its panel, so the
 * fill rule can't cut a hole where it overlaps.
 */
function bridge(b: BuiltSculpt, pieces: readonly SculptPiece[], at: ReadonlyMap<number, number>) {
  for (const [i, loop] of b.panels.entries()) {
    for (let e = 0; e < loop.length; e++) {
      const j = b.edges[i]![e]!.other;
      if (j < i) continue;
      const [u, v] = [loop[e]!, loop[(e + 1) % loop.length]!];
      const mine = pieces[i]!.points;
      const theirs = pieces[j]!.points;
      const [ju, jv] = [b.panels[j]!.indexOf(u), b.panels[j]!.indexOf(v)];
      const a: [V2, V2] = [mine[e]!, mine[(e + 1) % loop.length]!];
      const c: [V2, V2] = [theirs[ju]!, theirs[jv]!];
      if (Math.hypot(a[0][0] - c[0][0], a[0][1] - c[0][1]) < GAP && Math.hypot(a[1][0] - c[1][0], a[1][1] - c[1][1]) < GAP) continue;
      const owner = (at.get(i) ?? 0) <= (at.get(j) ?? 0) ? i : j;
      const strip: V2[] = [a[0], a[1], c[1], c[0]];
      if (Math.sign(doubleArea(strip)) !== Math.sign(doubleArea(pieces[owner]!.points))) strip.reverse();
      pieces[owner]!.bridges.push(strip);
    }
  }
}
