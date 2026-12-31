import { lerp, settle } from './motion';
import type { SculptDef, SculptStep } from './sculpt';

type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

/** Blades in the fan. Even, so both guards lean the same way. */
const BLADES = 8;
/** The first two folds, as heights down the sheet: the foot of the fan, and the hem that brings the bottom edge up to it. */
const FOOT = 0.53;
const HEM = (1 + FOOT) / 2;
/** How wide the fan opens, guard to guard, in degrees. */
const OPEN = 104;

const smooth = (t: number) => t * t * (3 - 2 * t);
const within = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

/**
 * A sensu, the folding fan, made the way one is folded from a sheet: the bottom edge is rolled up twice so the ribs
 * show the paper's other side, the sheet is pleated one blade at a time (the finished pleats go over, then under, the
 * next crease, so it narrows by a blade with every fold), and the closed fan is pinched at its foot and flicked open.
 */
function fan(): SculptDef {
  const n = BLADES;
  const w = 1 / n;
  const rows = { T: 0, M: FOOT, H: HEM, E: 1 };
  const verts: Record<string, V2> = {};
  const panels: Record<string, string[]> = {};
  for (let k = 0; k <= n; k++) for (const [row, v] of Object.entries(rows)) verts[`${row}${k}`] = [k / n, v];
  for (let k = 0; k < n; k++) {
    for (const [name, a, b] of [['leaf', 'T', 'M'], ['rib', 'M', 'H'], ['hem', 'H', 'E']] as const) panels[`${name}${k}`] = [`${a}${k}`, `${a}${k + 1}`, `${b}${k + 1}`, `${b}${k}`];
  }

  // How far up the blade each row lies once the ribs are rolled up.
  const up = { T: FOOT, M: 0, H: HEM - FOOT, E: 0 };
  /** The fan `t` of the way from closed, face-on, to open: it turns to show its edge, then every blade swings out from the foot. */
  const opened = (t: number): Record<string, V3> => {
    const turn = (Math.PI / 2) * smooth(within(t, 0, 0.36));
    // The foot is pinched shut before the blades part, so each stays a flat blade and never twists.
    const pinch = smooth(within(t, 0.1, 0.36));
    const each = ((OPEN * Math.PI) / 180 / n) * settle(within(t, 0.32, 1), 0.5);
    // A blade keeps its width: what its tip has not opened across, it still stands in depth.
    const tip = Math.sqrt(Math.max(0, w * w - (2 * FOOT * Math.sin(each / 2)) ** 2));
    const drop = smooth(t);
    const out: Record<string, V3> = {};
    for (let k = 0; k <= n; k++) {
      const side = (n - k) % 2 ? -1 : 1;
      const a = (k - n / 2) * each;
      for (const [row, r] of Object.entries(up)) {
        const deep = (w * (1 - pinch) * (1 - r / FOOT) + tip * (r / FOOT)) / 2;
        const x = (1 - drop) * (0.5 - w / 2) + r * Math.sin(a) + side * deep * Math.cos(turn);
        out[`${row}${k}`] = [x, 0.5 - FOOT - 0.22 * drop + r * Math.cos(a), side * deep * Math.sin(turn)];
      }
    }
    return out;
  };

  const pleat = (j: number): SculptStep => ({
    note: j % 2 ? `Pleat ${j}: over` : `Pleat ${j}: under`,
    ops: [{ set: (u) => u < j / n - 1e-6, axis: [`T${j}`, `M${j}`], angle: j % 2 ? 180 : -180 }],
    // The hand finds its rhythm: each pleat a little quicker than the last.
    time: lerp(0.85, 0.6, (j - 1) / (n - 2)),
    // What is left of the sheet stays in the middle as it narrows.
    view: { x: (-17 * j * w) / 2 },
  });
  return {
    verts,
    panels,
    steps: [
      { note: 'Fold the bottom edge up', ops: [{ set: (_, v) => v > HEM + 1e-6, axis: ['H0', `H${n}`], angle: 180 }] },
      { note: 'Fold it up again for the ribs', ops: [{ set: (_, v) => v > FOOT + 1e-6, axis: ['M0', `M${n}`], angle: 180 }], view: { y: 3.2 } },
      ...Array.from({ length: n - 1 }, (_, i) => pleat(i + 1)),
      {
        note: 'Pinch the foot and flick it open',
        ops: [{ to: opened(1), via: Array.from({ length: 15 }, (_, i) => opened((i + 1) / 16)), loosen: 2 }],
        ease: 'linear',
        time: 2.2,
        view: { rx: -12, ry: 0, x: 0, y: 0, s: 1.45 },
      },
    ],
  };
}
export const FAN: SculptDef = fan();
