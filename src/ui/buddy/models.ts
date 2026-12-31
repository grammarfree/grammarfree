import type { PoseDef } from './origami';
import { FAN } from './fan';

const FLAT_VIEW = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 } as const;

export const MODELS = {
  flat: { label: 'Flat', creases: [], view: FLAT_VIEW, pad: 1, props: ['ideas'] },
  grip: {
    label: 'Grip',
    creases: [{ from: [0.6, 1], to: [1, 0.6], toward: [1, 1], angle: 140, roll: 0.55, note: 'Curl the corner round the handle' }],
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    pad: 1,
    pace: 0.55,
    props: ['magnifier'],
  },
  // Tucked in: the bottom of the note folds up over it like a blanket, under the shut eyes, and the pad shows below as the bed.
  tucked: {
    label: 'Tucked in',
    creases: [{ from: [0, 0.76], to: [1, 0.76], toward: [0.5, 1], angle: 170, roll: 0.45, note: 'Pull the bottom edge up' }],
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 1, s: 1 },
    pad: 1,
    pace: 0.8,
  },
  plane: {
    label: 'Paper plane',
    flies: true,
    creases: [
      { from: [0.5, 0], to: [0, 0.5], toward: [0, 0], angle: -180, note: 'Fold both corners to the middle' },
      { from: [0.5, 0], to: [1, 0.5], toward: [1, 0], angle: -180, with: true },
      { from: [0.5, 0], to: [0.0858, 1], toward: [0, 0.9], angle: -180, note: 'Fold the edges in again' },
      { from: [0.5, 0], to: [0.9142, 1], toward: [1, 0.9], angle: -180, with: true },
      { from: [0.5, 0], to: [0.5, 1], toward: [1, 0.5], angle: 180, note: 'Fold it in half' },
      { from: [0.4, 0], to: [0.4, 1], toward: [0, 0.8], angle: -86, only: 'left', note: 'Open the wings' },
      { from: [0.4, 0], to: [0.4, 1], toward: [0, 0.8], angle: -86, only: 'right', with: true },
    ],
    view: { rx: 20, ry: -65, rz: 40, x: 1.5, y: 0.5, s: 1 },
    pad: 0,
    faceless: true,
    exit: true,
    pace: 0.2,
  },
  fan: {
    label: 'Fan',
    creases: [],
    sculpt: FAN,
    // A sculpture turns by its own views (see sculpt.ts).
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    pad: 0,
    faceless: true,
    exit: true,
    pace: 0.5,
  },
  droop: {
    label: 'Droop',
    creases: [{ from: [0.54, 0], to: [1, 0.46], toward: [1, 0], angle: 152, roll: 0.6, note: 'Let the corner flop over' }],
    view: { rx: 0, ry: 0, rz: -3, x: 0, y: 0.3, s: 1 },
    pad: 1,
    pace: 0.7,
  },
} as const satisfies Record<string, PoseDef>;
export type { Crease } from './origami';
