/*
  Folded sculptures, as data (see src/ui/buddy/sculpt.ts for how they play).

  The crane is the classic one. Its crease pattern is the bird base: the square cut
  by both diagonals, the 22.5 degree lines out of every corner and the middle lines
  they meet, which gives four kites round the corners (neck, tail and two wings)
  and a diamond for the body. The sheet is folded on one diagonal, so the two halves
  lie as two layers; every vertex has a twin on the other layer. Vertices on the
  fold itself are shared.
*/

import type { SculptDef, SculptOp, SculptStep } from '../ui/buddy/sculpt';

type V2 = readonly [number, number];

/** The other half of the sheet, across the diagonal from A to C. */
const swap = ([u, v]: V2): V2 => [v, u];
/** The sheet seen across the other diagonal: the tail is the neck's twin. */
const across = ([u, v]: V2): V2 => [1 - v, 1 - u];

const T = Math.SQRT2 - 1;

/** Vertices on one half of the sheet (u > v); the twin of `x` is `x'`. */
const HALF: Record<string, V2> = {
  B: [1, 0],
  Mab: [0.5, 0],
  Mbc: [1, 0.5],
  N1: [0.5, T / 2],
  N3: [1 - T / 2, 0.5],
  // Where the neck's reverse folds cut it, and the same cuts in the tucked kite edge.
  K2: [0.2912, 0.1206],
  H2: [0.14, 0.058],
  Hs1: [0.2, 0],
};

/** On the fold itself, shared by both halves. */
const SPINE: Record<string, V2> = {
  A: [0, 0],
  C: [1, 1],
  X1: [0.5 - 0.1464, 0.5 - 0.1464],
  X3: [0.5 + 0.1464, 0.5 + 0.1464],
  H1: [0.1415, 0.1415],
};

function crane(): SculptDef {
  const verts: Record<string, V2> = { ...SPINE };
  for (const [n, p] of Object.entries(HALF)) verts[n] = p;
  for (const [n, p] of Object.entries(HALF)) verts[`${n}'`] = swap(p);
  // The tail's cuts are the neck's, seen across the other diagonal.
  const tail: Record<string, V2> = { K4: across(HALF.K2!) };
  for (const [n, p] of Object.entries(tail)) {
    verts[n] = p;
    verts[`${n}'`] = swap(p);
  }

  const half = (twin: boolean): Record<string, string[]> => {
    const t = twin ? "'" : '';
    const s = (n: string) => (n in SPINE ? n : n + t);
    const out: Record<string, string[]> = {
      body: ['X1', 'N1', 'N3', 'X3'],
      neckRoot: ['X1', 'N1', 'K2'],
      neckMid: ['X1', 'K2', 'H2', 'H1'],
      head: ['H1', 'H2', 'A'],
      neckSkirtRoot: ['Mab', 'N1', 'K2'],
      neckSkirtMid: ['Mab', 'K2', 'H2', 'Hs1'],
      neckSkirtHead: ['Hs1', 'H2', 'A'],
      tailRoot: ['X3', 'N3', 'K4'],
      tailTip: ['X3', 'K4', 'C'],
      tailSkirtRoot: ['Mbc', 'N3', 'K4'],
      tailSkirtTip: ['Mbc', 'K4', 'C'],
      wingFront: ['Mab', 'B', 'N1'],
      wingMid: ['B', 'N3', 'N1'],
      wingBack: ['B', 'Mbc', 'N3'],
    };
    return Object.fromEntries(Object.entries(out).map(([k, loop]) => [k + t, loop.map(s)]));
  };
  const panels = { ...half(false), ...half(true) };

  // Each half's ops are the other's turned over: the back layer folds the way the front one does, mirrored.
  const both = (make: (t: string, dir: 1 | -1) => SculptOp[]): SculptOp[] => [...make('', -1), ...make("'", 1)];
  const names = (t: string, ...n: string[]) => n.map((x) => (x in SPINE ? x : x + t));
  const panelsOf = (t: string, ...n: string[]) => n.map((x) => x + t);

  const steps: SculptStep[] = [
    {
      note: 'Fold the square corner to corner',
      ops: [{ set: (u, v) => v - u > 1e-6, axis: ['A', 'C'], angle: -180 }],
      view: { pre: -45, orbit: true },
    },
    {
      // The kite folds: the raw edges of the neck and the tail meet the middle line and tuck inside. Both layers fold
      // back together, the way two sheets fold as one; swung towards each other they would pass through one another
      // and the back layer would flash its reverse on top. They end in the same place either way.
      note: 'Fold the edges in to the middle to narrow the legs',
      ops: both((t, dir) => [
        {
          set: names(t, 'Mab', 'Hs1'),
          axis: ['A', 'N1' + t],
          angle: -180,
          land: dir > 0 ? { above: panelsOf(t, 'neckRoot', 'neckMid', 'head') } : { below: panelsOf(t, 'neckRoot', 'neckMid', 'head') },
        },
        {
          set: names(t, 'Mbc'),
          axis: ['C', 'N3' + t],
          angle: -180,
          land: dir > 0 ? { above: panelsOf(t, 'tailRoot', 'tailTip') } : { below: panelsOf(t, 'tailRoot', 'tailTip') },
        },
      ]),
    },
    {
      note: 'Reverse-fold the neck and the tail up',
      view: { rx: -6, ry: 14, y: 1.2 },
      ops: [
        { set: ['H1', 'H2', "H2'", 'A', 'Hs1', "Hs1'"], axis: ['X1', 'K2'], angle: 180 },
        { set: ['C'], axis: ['X3', 'K4'], angle: 180 },
      ],
    },
    {
      note: 'Reverse-fold the head down',
      view: { rx: -12, ry: 28, y: 2.2 },
      ops: [{ set: ['A'], axis: ['H1', 'H2'], angle: 180 }],
    },
    {
      // Each wing opens away from the other. (Swung the other way they pass through one another on the way down, and
      // the far wing flashes on top for a frame.)
      note: 'Pull the wings down',
      pop: true,
      ops: [
        { set: ['B'], axis: ['N1', 'N3'], angle: 50 },
        { set: ["B'"], axis: ["N1'", "N3'"], angle: -50 },
      ],
      view: { rx: -22, ry: 55, y: 5.6, s: 1.3 },
    },
  ];
  // A crane's wing is a flap of two layers with the paper's front outside, so it shows the front from above and below.
  const doubled = ['', "'"].flatMap((t) => panelsOf(t, 'wingFront', 'wingMid', 'wingBack'));
  return { verts, panels, doubled, steps };
}

export const CRANE = crane();
