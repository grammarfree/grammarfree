import type { SculptDef } from './sculpt';
type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

// ---------------------------------------------------------------- fan

/**
 * A folding fan: the sheet pleated like an accordion and spread on its pivot. Every pleat is a triangle
 * on the pivot, so ridges and valleys fan out from one point as they do in a real fan.
 */
function fan(): SculptDef {
  const n = 12;
  const verts: Record<string, V2> = { P: [0.5, 1], SL: [0, 1], SR: [1, 1] };
  const shape: Record<string, V3> = { P: [0, -0.42, 0], SL: [-0.03, -0.5, 0.01], SR: [0.03, -0.5, -0.01] };
  const panels: Record<string, string[]> = {};
  const span = (62 * Math.PI) / 180;
  for (let k = 0; k <= n; k++) {
    verts[`T${k}`] = [k / n, 0];
    const a = -span + (2 * span * k) / n;
    shape[`T${k}`] = [0.82 * Math.sin(a), -0.42 + 0.82 * Math.cos(a), k % 2 ? 0.045 : -0.045];
  }
  panels.stickL = ['P', 'SL', 'T0'];
  panels.stickR = ['P', 'T12', 'SR'];
  for (let k = 0; k < n; k++) panels[`pleat${k}`] = ['P', `T${k}`, `T${k + 1}`];
  return {
    verts,
    panels,
    steps: [{ note: 'Pleat the paper and fan it out', ops: [{ to: shape, arc: 0.2 }], ease: 'inOut', view: { rx: -14, ry: 18, y: -0.5, s: 0.88 } }],
  };
}
export const FAN: SculptDef = fan();
