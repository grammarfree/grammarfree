/*
  The small 3D maths the folding code shares: rigid motions as a 3x3 rotation
  (row-major) followed by a shift, a turn about a line, and the view that carries a
  folded shape round to face you.
*/

export type V3 = [number, number, number];
/** A rigid motion: a 3x3 rotation, row-major, then a translation. */
export type Mat = number[];

/** How a whole folded shape is turned to face you: degrees about x, y and z, then a shift and a scale. */
export interface ViewTurn {
  rx: number;
  ry: number;
  rz: number;
  /** A turn about z made first, to stand a sculpture's axis upright before the tilt. */
  pre?: number;
  /** Turn the camera round the shape (about the vertical, `ry`) and then raise it (`rx`), instead of tipping the shape first. */
  orbit?: boolean;
  x: number;
  y: number;
  s: number;
}

export const ID: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

export function apply(m: Mat, x: number, y: number, z: number): V3 {
  return [
    m[0]! * x + m[1]! * y + m[2]! * z + m[9]!,
    m[3]! * x + m[4]! * y + m[5]! * z + m[10]!,
    m[6]! * x + m[7]! * y + m[8]! * z + m[11]!,
  ];
}

/** a after b. */
export function compose(a: Mat, b: Mat): Mat {
  const r: Mat = new Array(12);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!;
    r[9 + i] = a[i * 3]! * b[9]! + a[i * 3 + 1]! * b[10]! + a[i * 3 + 2]! * b[11]! + a[9 + i]!;
  }
  return r;
}

export function invert(m: Mat): Mat {
  const r: Mat = [m[0]!, m[3]!, m[6]!, m[1]!, m[4]!, m[7]!, m[2]!, m[5]!, m[8]!, 0, 0, 0];
  for (let i = 0; i < 3; i++) r[9 + i] = -(r[i * 3]! * m[9]! + r[i * 3 + 1]! * m[10]! + r[i * 3 + 2]! * m[11]!);
  return r;
}

/** Turn `deg` degrees about the line from a to b (right-handed). */
export function about(a: V3, b: V3, deg: number): Mat {
  let [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(x, y, z) || 1;
  x /= len;
  y /= len;
  z /= len;
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = 1 - c;
  const r: Mat = [
    c + x * x * k, x * y * k - z * s, x * z * k + y * s,
    y * x * k + z * s, c + y * y * k, y * z * k - x * s,
    z * x * k - y * s, z * y * k + x * s, c + z * z * k,
    0, 0, 0,
  ];
  const [px, py, pz] = apply(r, a[0], a[1], a[2]);
  r[9] = a[0] - px;
  r[10] = a[1] - py;
  r[11] = a[2] - pz;
  return r;
}

export function euler(v: ViewTurn, cx: number, cy: number): Mat {
  const rad = Math.PI / 180;
  const [sx, cxr] = [Math.sin(v.rx * rad), Math.cos(v.rx * rad)];
  const [sy, cyr] = [Math.sin(v.ry * rad), Math.cos(v.ry * rad)];
  const [sz, czr] = [Math.sin(v.rz * rad), Math.cos(v.rz * rad)];
  const X: Mat = [1, 0, 0, 0, cxr, -sx, 0, sx, cxr, 0, 0, 0];
  const Y: Mat = [cyr, 0, sy, 0, 1, 0, -sy, 0, cyr, 0, 0, 0];
  const Z: Mat = [czr, -sz, 0, sz, czr, 0, 0, 0, 1, 0, 0, 0];
  const s = v.s;
  const S: Mat = [s, 0, 0, 0, s, 0, 0, 0, s, 0, 0, 0];
  const to: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, -cx, -cy, 0];
  const back: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, cx + v.x, cy + v.y, 0];
  const p = ((v.pre ?? 0) * Math.PI) / 180;
  const P: Mat = [Math.cos(p), -Math.sin(p), 0, Math.sin(p), Math.cos(p), 0, 0, 0, 1, 0, 0, 0];
  const tilt = v.orbit ? compose(X, Y) : compose(Y, X);
  return compose(back, compose(S, compose(Z, compose(tilt, compose(P, to)))));
}


/** Light on the paper, from above-left and in front. */
export const LIGHT: V3 = (() => {
  const v = [-0.35, -0.55, 0.76];
  const l = Math.hypot(...(v as [number, number, number]));
  return v.map((x) => x / l) as V3;
})();
/** How far away the eye is: a gentle perspective. */
export const EYE = 70;
/** How far apart stacked layers sit, in the buddy's 24-unit space. */
export const LAYER = 0.04;

/**
 * A flap laid flat lands on top of every layer when `up` is positive, under them all otherwise, its own layers
 * reversed. `layer` holds each piece's place in the stack; the pieces in `movers` are given their new places.
 */
export function landFlap(layer: number[], movers: readonly number[], up: number) {
  if (!movers.length) return;
  const [lo, hi] = [Math.min(...layer), Math.max(...layer)];
  const mine = movers.map((i) => layer[i]!);
  const [mlo, mhi] = [Math.min(...mine), Math.max(...mine)];
  for (const i of movers) layer[i] = up > 0 ? hi + 1 + (mhi - layer[i]!) : lo - 1 - (layer[i]! - mlo);
}

/** Whether a panel shows you the side its normal `n` points out of, `c` being any point on it. You stand `EYE` away, so near edge-on it matters where on the page the panel is. */
export const facesYou = (n: V3, c: V3) => (12 - c[0]) * n[0] + (12 - c[1]) * n[1] + (EYE - c[2]) * n[2] >= 0;

/** Light on a unit normal for paper facing the viewer (`front`), -1 (dark) .. 1 (bright); 0 is the paper lying flat. */
export function lightOn(n: V3, front: boolean): number {
  const s = front ? 1 : -1;
  const lit = s * (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) - LIGHT[2];
  const light = lit > 0 ? lit / (1 - LIGHT[2]) : lit / (1 + LIGHT[2]);
  return Math.max(-1, Math.min(1, light));
}

export const SHEET = { x: 3.5, y: 3.5, size: 17 } as const;

/** Twice the signed area of a polygon in screen space. */
export function doubleArea(points: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum;
}
