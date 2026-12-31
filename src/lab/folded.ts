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
  view: { rx: 8, ry: 14, rz: 0, pre: 45, x: 0, y: 0, s: 1 },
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
  view: { rx: 0, ry: 0, rz: 0, pre: 45, x: 0, y: 0, s: 1.6 },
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
  view: { rx: 0, ry: 0, rz: 0, pre: 45, x: 0, y: 0, s: 1.2, tilt: { axis: 45, by: -72 } },
  pad: 0,
  faceless: true,
  pace: 0.6,
};

/** Mount Fuji: a corner folded up for the slopes, its tip turned down so the paper's other side is the snow, and the peak levelled. */
export const FUJI: PoseDef = {
  label: 'Mount Fuji',
  creases: [
    { ...level(1), toward: [1, 1], angle: 180, note: 'Fold the bottom corner up for the slopes' },
    { ...level(0.4), toward: [0, 0], angle: -180, only: LOWER, note: 'Turn the front tip down for the snow' },
    { ...level(0.22), toward: [0, 0], angle: -180, only: UPPER, note: 'Fold the peak behind, flat' },
  ],
  view: { rx: 0, ry: 0, rz: 0, pre: 45, x: 0, y: 0, s: 1 },
  pad: 0,
  faceless: true,
  pace: 0.45,
};
