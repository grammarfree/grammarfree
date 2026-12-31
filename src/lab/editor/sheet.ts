/*
  The two ways the crease editor lays the paper out, in the 0..1 square: unfolded, with the whole
  crease pattern on it, and as it lies when a crease is folded. A crease is written in the second (see
  `Crease` in origami.ts); a `Frame` carries points between the two, so it can be drawn and dragged on either.
*/

import { buildDef, render, SHEET, type PoseDef, type V2 } from '../../ui/buddy/origami';

const FLAT = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 } as const;
const unit = (x: number, y: number): V2 => [(x - SHEET.x) / SHEET.size, (y - SHEET.y) / SHEET.size];
const SQUARE: V2[][] = [[[0, 0], [1, 0], [1, 1], [0, 1]]];

const upTo = (def: PoseDef, n: number) => buildDef({ ...def, creases: def.creases.slice(0, n), sculpt: undefined, view: FLAT, pad: 1 });

/** The paper as it lies after the first `n` creases, top-down. */
export function lyingAfter(def: PoseDef, n: number): V2[][] {
  try {
    const folded = upTo(def, n);
    return render(folded, folded.steps.map((s) => s.angle), 0).map((p) => p.points.map(([x, y]) => unit(x, y)));
  } catch {
    return SQUARE;
  }
}

/** The unfolded sheet cut along everything the first `n` creases fold: the crease pattern. */
export function patternAfter(def: PoseDef, n: number): V2[][] {
  try {
    return upTo(def, n).facets.map((f) => f.poly.map(([x, y]) => unit(x, y)));
  } catch {
    return SQUARE;
  }
}

/** Carries points between the unfolded sheet and the paper as it lies before a crease. */
export interface Frame {
  toSheet: (p: V2) => V2;
  toLying: (p: V2) => V2;
}

export const SAME: Frame = { toSheet: (p) => p, toLying: (p) => p };

/** A line's start, its direction, and the direction across it (`hand` -1 mirrors it). */
function axes(a: V2, b: V2, hand: 1 | -1): [V2, V2, V2] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return [a, u, [-u[1] * hand, u[0] * hand]];
}

const carry = ([a, u, v]: [V2, V2, V2], [c, s, t]: [V2, V2, V2]) => (p: V2): V2 => {
  const d = [p[0] - a[0], p[1] - a[1]] as const;
  const along = d[0] * u[0] + d[1] * u[1];
  const across = d[0] * v[0] + d[1] * v[1];
  return [c[0] + along * s[0] + across * t[0], c[1] + along * s[1] + across * t[1]];
};

/** The frame of the paper crease `k` hinges on, or null when the creases up to it do not fold. */
export function frameOf(def: PoseDef, k: number): Frame | null {
  const c = def.creases[k];
  if (!c) return null;
  try {
    const { steps, facets } = upTo(def, k + 1);
    // A rolled crease adds soft bends before its hinge. The last cut is the hinge itself.
    const st = steps[steps.length - 1]!;
    // Each flat fold that carried this paper turned it over once.
    const turned = steps.slice(0, -1).filter((s, j) => s.flat && facets[st.ref]!.moves[j]).length % 2 === 1;
    const hand = turned ? -1 : 1;
    const side = (c.to[0] - c.from[0]) * (c.toward[1] - c.from[1]) - (c.to[1] - c.from[1]) * (c.toward[0] - c.from[0]);
    // The engine turns a crease round so a valley comes towards the paper's face; follow it.
    const [a, b] = side * hand > 0 ? [c.from, c.to] : [c.to, c.from];
    const sheet = axes(unit(st.a[0], st.a[1]), unit(st.b[0], st.b[1]), 1);
    const lying = axes(a, b, hand);
    return { toSheet: carry(lying, sheet), toLying: carry(sheet, lying) };
  } catch {
    return null;
  }
}
