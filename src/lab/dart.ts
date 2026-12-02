/*
  A dartboard sculpture: the base of most of the animals and flowers.

  The square is cut into a diamond (corners of the diamond are the middle of each side
  of the sheet) and four corner flaps. The diamond is a set of rings round the middle,
  zipped into triangles. The first fold of every dartboard is the classic blintz: the
  four corners go to the middle. The second step then shapes the whole thing, sliding
  each corner of every panel to its place in the model (see SculptShape in sculpt.ts).

  Everything is written for the right half of the model (the sheet's right, x > 0) and
  mirrored for the left, so a model is a short list of numbers. Points on the middle
  line are shared by both halves and must have x = 0.

  Paper units for the shape: the sheet is 1 across, x right, y up, z towards the viewer.
*/

import type { SculptDef, SculptStep } from '../ui/buddy/sculpt';

type V2 = readonly [number, number];
export type P3 = readonly [number, number, number];

/** A ring vertex: where it lies in the flat sheet (u, v; y down) and where it ends up (x, y, z). */
export type RingPoint = readonly [number, number, number, number, number];

/** A corner flap's three tip points: the corner itself, and a point on each of the two sheet sides it spans. */
export interface Corner {
  tip: P3;
  /** The side point on the flap's first side (clockwise from the diamond's edge point), if the flap is to bend. */
  a?: P3;
  /** The side point on the flap's second side. */
  b?: P3;
}

export interface DartSpec {
  /** Where the middle of the sheet goes. */
  centre: P3;
  /**
   * Rings round the middle, innermost first, each from the top edge-point of the diamond to the bottom one
   * down the right, so first and last of a ring lie on the middle line (u = 0.5, x = 0).
   * The last ring is the diamond itself: it must pass through (0.5, 0), (1, 0.5) and (0.5, 1).
   */
  rings: readonly (readonly RingPoint[])[];
  /** The upper right corner flap, which folds along the diamond edge from top to right, and the lower right one. */
  ne: Corner;
  se: Corner;
  /** Shown above the steps in the lab. */
  notes?: { fold?: string; shape?: string };
  /** How the model is turned to face you at the end. */
  view?: SculptStep['view'];
  /** Let the model settle with a little overshoot. */
  pop?: boolean;
  /** The sheet's corners fold to the middle first (default); false for a model that starts straight from the shape. */
  blintz?: boolean;
  /** The shape's arch: how far a vertex bows out of the sheet on its way, as a fraction of its travel. */
  arc?: number;
}

const prime = (n: string) => `${n}'`;

/** Mirror a point across the middle line. */
const mir = ([u, v]: V2): V2 => [1 - u, v];
const mir3 = ([x, y, z]: P3): P3 => [-x, y, z];

export function dart(spec: DartSpec): SculptDef {
  const verts: Record<string, V2> = {};
  const shape: Record<string, P3> = {};
  const add = (name: string, flat: V2, at: P3) => {
    verts[name] = flat;
    shape[name] = at;
    return name;
  };
  const addPair = (name: string, flat: V2, at: P3): [string, string] => {
    if (Math.abs(flat[0] - 0.5) < 1e-9) {
      if (Math.abs(at[0]) > 1e-9) throw new Error(`dart: ${name} lies on the middle line but not at x = 0`);
      add(name, flat, at);
      return [name, name];
    }
    add(name, flat, at);
    add(prime(name), mir(flat), mir3(at));
    return [name, prime(name)];
  };

  add('O', [0.5, 0.5], spec.centre);
  // Each ring as a full loop of names, clockwise from the top edge-point: down the right, back up the left.
  const loops: string[][] = spec.rings.map((ring, r) => {
    const right: string[] = [];
    const left: string[] = [];
    ring.forEach(([u, v, x, y, z], j) => {
      const [a, b] = addPair(`r${r}_${j}`, [u, v], [x, y, z]);
      right.push(a);
      if (b !== a) left.unshift(b);
    });
    return [...right, ...left];
  });

  const panels: Record<string, string[]> = {};
  const tri = (key: string, a: string, b: string, c: string) => (panels[key] = [a, b, c]);
  const angle = (n: string) => {
    const [u, v] = verts[n]!;
    return (Math.atan2(v - 0.5, u - 0.5) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI);
  };

  // Round the middle.
  const first = loops[0]!;
  first.forEach((n, i) => tri(`o${i}`, 'O', n, first[(i + 1) % first.length]!));
  // Between rings: zip two loops that both start on the top of the middle line.
  for (let r = 0; r + 1 < loops.length; r++) {
    const A = loops[r]!;
    const B = loops[r + 1]!;
    const aa = A.map(angle);
    const bb = B.map(angle);
    let i = 0;
    let j = 0;
    let k = 0;
    while (i < A.length - 1 || j < B.length - 1) {
      const stepA = j === B.length - 1 || (i < A.length - 1 && aa[i + 1]! <= bb[j + 1]!);
      if (stepA) {
        tri(`z${r}_${k++}`, A[i]!, A[i + 1]!, B[j]!);
        i++;
      } else {
        tri(`z${r}_${k++}`, A[i]!, B[j + 1]!, B[j]!);
        j++;
      }
    }
    tri(`z${r}_${k++}`, A[A.length - 1]!, A[0]!, B[0]!);
    tri(`z${r}_${k++}`, A[A.length - 1]!, B[0]!, B[B.length - 1]!);
  }

  // The diamond's edge points: top, right, bottom, left.
  const outer = loops[loops.length - 1]!;
  const named = (u: number, v: number) => {
    const hit = outer.find((n) => Math.abs(verts[n]![0] - u) < 1e-9 && Math.abs(verts[n]![1] - v) < 1e-9);
    if (!hit) throw new Error(`dart: the last ring has no point at (${u}, ${v})`);
    return hit;
  };
  const T = named(0.5, 0);
  const R = named(1, 0.5);
  const B = named(0.5, 1);
  const L = named(0, 0.5);

  const flaps: { set: string[]; axis: [string, string] }[] = [];
  const flap = (key: string, p: string, q: string, corner: V2, c: Corner, pa: V2, pb: V2, mirrored: boolean) => {
    const sx = mirrored ? mir3 : (x: P3) => x;
    const sf = mirrored ? mir : (x: V2) => x;
    const k = add(`c${key}`, sf(corner), sx(c.tip));
    const set = [k];
    // Outer-ring points lying along the diamond edge between p and q (the model's silhouette may have a bend there).
    const [pu, pv] = verts[p]!;
    const [qu, qv] = verts[q]!;
    const mids = outer.filter((n) => {
      const [u, v] = verts[n]!;
      const cross = (qu - pu) * (v - pv) - (qv - pv) * (u - pu);
      const dot = (u - pu) * (qu - pu) + (v - pv) * (qv - pv);
      return Math.abs(cross) < 1e-9 && dot > 1e-9 && dot < (qu - pu) ** 2 + (qv - pv) ** 2 - 1e-9;
    });
    if (mids.length > 1) throw new Error('dart: at most one bend point per diamond edge');
    const m = mids[0];
    if (c.a || c.b) {
      const a = add(`a${key}`, sf(pa), sx(c.a ?? midpoint3(shape[p]!, c.tip)));
      const b = add(`b${key}`, sf(pb), sx(c.b ?? midpoint3(c.tip, shape[q]!)));
      if (m) {
        // Polygon p, m, q, b, corner, a, cut into four triangles.
        tri(`f${key}0`, p, m, a);
        tri(`f${key}1`, m, q, b);
        tri(`f${key}2`, m, b, a);
      } else {
        tri(`f${key}0`, p, a, q);
        tri(`f${key}2`, a, b, q);
      }
      tri(`f${key}1x`, a, k, b);
      set.push(a, b);
    } else if (m) {
      tri(`f${key}a`, p, m, k);
      tri(`f${key}b`, m, q, k);
    } else tri(`f${key}`, p, k, q);
    flaps.push({ set, axis: [p, q] });
  };
  // Flat spots of the side points: halfway from the edge point to the corner, and from the corner to the next one.
  flap('NE', T, R, [1, 0], spec.ne, [0.75, 0], [1, 0.25], false);
  flap('SE', R, B, [1, 1], spec.se, [1, 0.75], [0.75, 1], false);
  flap('SW', B, L, [0, 1], mirrorCorner(spec.se), [0.25, 1], [0, 0.75], false);
  flap('NW', L, T, [0, 0], mirrorCorner(spec.ne), [0, 0.25], [0.25, 0], false);

  const steps: SculptStep[] = [];
  if (spec.blintz !== false) {
    steps.push({
      note: spec.notes?.fold ?? 'Fold the four corners to the middle',
      ops: flaps.map((f) => ({ set: f.set, axis: f.axis, angle: 180 })),
    });
  }
  steps.push({
    note: spec.notes?.shape ?? 'Shape the model',
    ops: [{ to: shape, arc: spec.arc ?? 0.25 }],
    pop: spec.pop ?? true,
    view: spec.view,
  });
  return { verts, panels, steps };
}

const midpoint3 = (a: P3, b: P3): P3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** The left-hand corner flap is the right-hand one mirrored: the same tip, seen across the middle line. */
function mirrorCorner(c: Corner): Corner {
  // Seen across the middle line the flap's two sides swap places.
  return { tip: mir3(c.tip), a: c.b && mir3(c.b), b: c.a && mir3(c.a) };
}
