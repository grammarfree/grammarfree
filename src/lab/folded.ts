/*
  Classic models, folded the way they are taught: every step is a straight crease, so the paper is only ever turned
  over a fold and never stretched. Each is worked on the diagonal (its view turns the sheet so that the top left
  corner is up) and `only` picks which layer a fold takes, by where that paper lies in the unfolded sheet.
*/
import type { PoseDef, V2 } from '../ui/buddy/origami';

const TOP_RIGHT: readonly V2[] = [[0.5, 0], [1, 0], [1, 0.5], [0.5, 0.5]];
const BOTTOM_LEFT: readonly V2[] = [[0, 0.5], [0.5, 0.5], [0.5, 1], [0, 1]];
const TOP_LEFT: readonly V2[] = [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]];
const BOTTOM_RIGHT: readonly V2[] = [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]];
const UPPER: readonly V2[] = [[0, 0], [1, 0], [0, 1]];
const LOWER: readonly V2[] = [[1, 0], [1, 1], [0, 1]];

/** The two points where the line `x + y = k` crosses the lower right of the sheet: level, once the model is turned. */
const level = (k: number): { from: V2; to: V2 } => (k > 1 ? { from: [1, k - 1], to: [k - 1, 1] } : { from: [k, 0], to: [0, k] });

/** A yacht: the sheet folded to a triangle, one tip tucked up as the hull and the other stood up behind it as the sail. */
export const BOAT: PoseDef = {
  label: 'Boat',
  creases: [
    { ...level(1), toward: [0, 0], angle: -180, note: 'Fold the top corner behind' },
    { ...level(1.54), toward: [1, 1], angle: 180, only: LOWER, note: 'Fold the front tip up for the hull' },
    { ...level(1.12), toward: [1, 1], angle: 180, only: UPPER, note: 'Fold the back tip up for the sail' },
  ],
  view: { rx: 8, ry: 14, rz: 45, x: 0, y: 0, s: 0.95 },
  pad: 0,
  faceless: true,
  pace: 0.6,
};

/** The samurai helmet (kabuto), fold for fold. */
export const HELMET: PoseDef = {
  label: 'Samurai helmet',
  creases: [
    { ...level(1), toward: [0, 0], angle: -180, note: 'Fold the top corner behind' },
    { from: [0.5, 0.5], to: [1, 0.5], toward: [1, 0], angle: 180, note: 'Fold both sides down to the bottom corner' },
    { from: [0.5, 0.5], to: [0.5, 1], toward: [0, 1], angle: 180, with: true },
    { ...level(1.5), toward: [1, 1], angle: 180, only: TOP_RIGHT, note: 'Fold both tips up to the top' },
    { ...level(1.5), toward: [1, 1], angle: 180, only: BOTTOM_LEFT, with: true },
    { from: [0.75, 0.75], to: [0.66, 0.5], toward: [0.5, 0.5], angle: 180, only: [[0.5, 0], [1, 0], [1, 0.5]], note: 'Fold the horns out' },
    { from: [0.75, 0.75], to: [0.5, 0.66], toward: [0.5, 0.5], angle: 180, only: [[0, 0.5], [0.5, 1], [0, 1]], with: true },
    { ...level(1.63), toward: [1, 1], angle: 180, only: BOTTOM_RIGHT, note: 'Fold the front corner up' },
    { ...level(1.5), toward: [1, 1], angle: 180, only: BOTTOM_RIGHT, note: 'Fold the brim up' },
    { ...level(1.5), toward: [1, 1], angle: 180, only: TOP_LEFT, note: 'Fold the back corner behind' },
  ],
  view: { rx: 0, ry: 0, rz: 45, x: 0, y: 0, s: 1.3 },
  pad: 0,
  faceless: true,
  pace: 0.5,
};

/** A butterfly seen from above: a triangle with a contrasting edge, pinched along the middle with its wings let down. */
export const BUTTERFLY: PoseDef = {
  label: 'Butterfly',
  flies: true,
  creases: [
    { ...level(0.86), toward: [0, 0], angle: 180, note: 'Fold the top corner down, short of the bottom one' },
    { ...level(1.66), toward: [1, 1], angle: -180, note: 'Tuck the bottom corner behind' },
    { from: [0, 0], to: [1, 1], toward: [1, 0], angle: -180, note: 'Fold it in half behind' },
    { from: [0.33, 0.53], to: [0.81, 0.85], toward: [0, 1], angle: 104, only: [[0, 0], [1, 1], [0, 1]], note: 'Let the wings down' },
    { from: [0.33, 0.53], to: [0.81, 0.85], toward: [0, 1], angle: 104, only: [[0, 0], [1, 1], [1, 0]], with: true },
  ],
  view: { rx: 0, ry: 0, rz: 45, x: 0, y: 0, s: 1, tilt: { axis: 45, by: -72 } },
  pad: 0,
  faceless: true,
  pace: 0.6,
};

/** The corner of the sheet each lotus petal is made from, and the crease that turns its tip back out. */
const petal = (corner: readonly V2[], from: V2, to: V2) => ({ from, to, toward: [0.5, 0.5] as V2, angle: -132, only: corner });

/** A water lily: the corners folded to the middle, then each tip turned back out past the edge as a petal. */
export const LOTUS: PoseDef = {
  label: 'Lotus',
  creases: [
    { from: [0.5, 0], to: [1, 0.5], toward: [1, 0], angle: 180, note: 'Fold the first corner to the middle' },
    { from: [1, 0.5], to: [0.5, 1], toward: [1, 1], angle: 180, note: 'Fold the second corner in' },
    { from: [0.5, 1], to: [0, 0.5], toward: [0, 1], angle: 180, note: 'Fold the third corner in' },
    { from: [0, 0.5], to: [0.5, 0], toward: [0, 0], angle: 180, note: 'Fold the last corner in' },
    { ...petal([[0.5, 0], [1, 0], [1, 0.5]], [0.38, 0], [1, 0.62]), note: 'Turn the four tips back out as petals' },
    { ...petal([[1, 0.5], [1, 1], [0.5, 1]], [1, 0.38], [0.38, 1]), with: true },
    { ...petal([[0.5, 1], [0, 1], [0, 0.5]], [0.62, 1], [0, 0.38]), with: true },
    { ...petal([[0, 0.5], [0, 0], [0.5, 0]], [0, 0.62], [0.62, 0]), with: true },
  ],
  view: { rx: 24, ry: 0, rz: 45, x: 0, y: 0, s: 1 },
  pad: 0,
  faceless: true,
  pace: 0.5,
};
