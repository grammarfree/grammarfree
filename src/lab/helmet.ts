/*
  More folded sculptures, as data (see src/ui/buddy/sculpt.ts for how they play, crane.ts for the crane).

  The helmet is a mesh of panels that share their corners, so the paper never comes apart.
  A step may be a real flat fold, or a shape op that slides each corner to where it
  belongs in the finished model (paper units: x right, y up, z towards you).

  It is a samurai kabuto cut like a dartboard: the middle of the sheet is
  the point of the dome, two rings of panels make the dome, and the sheet's outer
  edge is the neck guard (shikoro) that fans out at the back and sides, with the
  front edge as the peak (mabizashi). The two front corners are cut off as
  triangles and become the horns (kuwagata) of the crest.
*/

import type { SculptDef, SculptOp, SculptShape } from '../ui/buddy/sculpt';

type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

// ---------------------------------------------------------------- helmet

/** The outer ring, clockwise from the front left: peak, front wing, back corner, back middle. */
const RING: V2[] = [
  [0.4, 1],
  [0.6, 1],
  [1, 0.6],
  [1, 0],
  [0.5, 0],
  [0, 0],
  [0, 0.6],
];
/** Where each outer vertex goes: the neck guard fans out and down at the back and sides, the peak juts forward. */
const GUARD: V3[] = [
  [-0.1, 0.12, 0.44],
  [0.1, 0.12, 0.44],
  [0.38, -0.05, 0.3],
  [0.46, -0.36, -0.26],
  [0, -0.42, -0.44],
  [-0.46, -0.36, -0.26],
  [-0.38, -0.05, 0.3],
];

function helmet(): SculptDef {
  const verts: Record<string, V2> = { P: [0.5, 0.5], HL: [0, 1], HR: [1, 1] };
  const panels: Record<string, string[]> = {};
  const n = RING.length;
  const scaled = (k: string, s: number) => RING.forEach(([u, v], i) => (verts[`${k}${i}`] = [0.5 + (u - 0.5) * s, 0.5 + (v - 0.5) * s]));
  scaled('A', 0.3);
  scaled('B', 0.62);
  RING.forEach((p, i) => (verts[`D${i}`] = p));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    panels[`a${i}`] = ['P', `A${i}`, `A${j}`];
    panels[`b${i}`] = [`A${i}`, `A${j}`, `B${j}`, `B${i}`];
    panels[`d${i}`] = [`B${i}`, `B${j}`, `D${j}`, `D${i}`];
  }
  panels.hornL = ['D6', 'HL', 'D0'];
  panels.hornR = ['D1', 'HR', 'D2'];

  const crown: Record<string, V3> = { P: [0, 0.58, 0.02] };
  RING.forEach(([u, v], i) => {
    const a = Math.atan2(u - 0.5, v - 0.5);
    const ring = (r: number, y: number): V3 => [r * Math.sin(a), y, r * Math.cos(a)];
    crown[`A${i}`] = ring(0.18, 0.4);
    crown[`B${i}`] = ring(0.34, 0.12);
  });
  const flare: Record<string, V3> = { HL: [-0.34, 0.42, 0.24], HR: [0.34, 0.42, 0.24] };
  GUARD.forEach((p, i) => (flare[`D${i}`] = p));

  return {
    verts,
    panels,
    steps: [
      {
        note: 'Fold the front corners in',
        ops: [
          { set: ['HL'], axis: ['D6', 'D0'], angle: 180 },
          { set: ['HR'], axis: ['D1', 'D2'], angle: 180 },
        ],
      },
      // The folded corners lie on the guard's front panels and tilt with them, or the crown would rise through them.
      // Each follows its panel's steeper side (the panels twist as the dome rounds), so it stays on top all the way across.
      { note: 'Raise the crown', ops: [{ to: crown, arc: 0.3, ride: { HL: ['D6', 'D0', 'B0'], HR: ['D1', 'D2', 'B1'] } }], pop: true },
      {
        note: 'Fan out the neck guard, lift the peak and horns',
        ops: [{ to: flare, arc: 0.2 }],
        pop: true,
        view: { rx: -8, ry: 10, y: 1.5, s: 0.9 },
      },
    ],
  };
}

export const HELMET: SculptDef = helmet();
