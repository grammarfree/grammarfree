/*
  The toolbar icon's shapes, from the buddy itself: the still frame the engine writes (`toAttrs`), read back into
  matrices so the icon is rounded exactly as the page's buddy is. `pnpm icons` writes them to
  src/ui/buddy/icon-shapes.json, which is all the extension ships.
*/
import { MOUTH_WIDTH } from '../src/ui/buddy/still';
import { BuddyMotion, scene, SQUARE, toAttrs, Z_PATH } from '../src/ui/buddy/character';
import type { IconMood, Matrix, Shape } from '../src/ui/buddy/icon';
const INK = '#2b2a22';
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;

const ID: Matrix = [1, 0, 0, 1, 0, 0];
export const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The SVG transforms the engine writes: matrix, translate, rotate (about a point), scale and skews. */
export function parseTransform(t = ''): Matrix {
  let m = ID;
  for (const [, fn, args] of t.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args!.trim().split(/[\s,]+/).map(Number);
    const [a = 0, b, c = 0] = v;
    const tan = Math.tan((a * Math.PI) / 180);
    if (fn === 'matrix') m = mul(m, v.slice(0, 6) as Matrix);
    else if (fn === 'translate') m = mul(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (fn === 'scale') m = mul(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (fn === 'skewX') m = mul(m, [1, 0, tan, 1, 0, 0]);
    else if (fn === 'skewY') m = mul(m, [1, tan, 0, 1, 0, 0]);
    else if (fn === 'rotate') {
      const r = (a * Math.PI) / 180;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      const cx = b ?? 0;
      m = mul(m, [1, 0, 0, 1, cx, c]);
      m = mul(m, [cos, sin, -sin, cos, 0, 0]);
      m = mul(m, [1, 0, 0, 1, -cx, -c]);
    }
  }
  return m;
}

export function iconTemplate(mood: IconMood, small: boolean): Shape[] {
  const bold = small ? (mood === 'asleep' ? 0.5 : 0.35) : 0;
  // The icon is drawn at 16 pixels (small) or up to 128 (full): the buddy decides what shows at that size.
  const f = toAttrs(scene(new BuddyMotion({ mood, reduced: true }).pose, small ? 16 : 128));
  const num = (k: string) => (f[k] === undefined ? 1 : Number(f[k]));
  const rig = parseTransform(f['rig:transform']);
  const face = mul(rig, parseTransform(f['look:transform']));
  const eyes = mul(face, parseTransform(f['eyes:transform']));
  const at = (base: Matrix, key: string) => mul(base, parseTransform(f[`${key}:transform`]));

  const out: Shape[] = [];
  const add = (s: Omit<Shape, 'alpha'>, alpha = 1) => {
    if (alpha > 0.01) out.push({ ...s, alpha });
  };

  add({ d: SQUARE, m: rig, fill: 'paper', stroke: 'rgba(0,0,0,0.1)', width: 0.5 });
  for (const side of ['L', 'R']) {
    add({ d: f[`eye${side}:d`]!, m: at(eyes, `eye${side}`), fill: INK, stroke: INK, width: 0.3 + bold });
    // The glint only earns its place at sizes where it will not blur.
    if (!small) add({ d: ellipse(0, 0, Number(f[`glint${side}:r`]), Number(f[`glint${side}:r`])), m: at(eyes, `glint${side}`), fill: '#fff' }, num(`glint${side}:opacity`));
  }
  add({ d: f['mouth:d']!, m: at(face, 'mouth'), fill: INK, stroke: INK, width: MOUTH_WIDTH + bold });
  if (!small) for (const z of ['z1', 'z2']) add({ d: Z_PATH, m: at(rig, z), stroke: INK, width: 0.9 }, num(`${z}:opacity`));
  return out;
}
