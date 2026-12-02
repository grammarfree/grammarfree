import type { PoseDef } from './origami';
import { FAN } from './fan';

const FLAT_VIEW = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 } as const;

export const MODELS = {
  flat: { label: 'Flat', creases: [], view: FLAT_VIEW, pad: 1, props: ['ideas'] },
  grip: {
    label: 'Grip',
    creases: [{ from: [0.72, 1], to: [1, 0.72], toward: [1, 1], angle: 125 }],
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    pad: 1,
    pace: 0.35,
    props: ['magnifier'],
  },
  half: {
    label: 'Half fold',
    creases: [{ from: [0.5, 0], to: [0.5, 1], toward: [1, 0.5], angle: -64 }],
    view: { rx: 6, ry: -26, rz: 0, x: 0.8, y: 0.4, s: 1 },
    face: { u: 0.25, v: 0.5, s: 0.8 },
    pad: 0,
    pace: 0.5,
  },
  plane: {
    label: 'Paper plane',
    flies: true,
    creases: [
      { from: [0.5, 0], to: [0, 0.5], toward: [0, 0], angle: -180 },
      { from: [0.5, 0], to: [1, 0.5], toward: [1, 0], angle: -180, with: true },
      { from: [0.5, 0], to: [0.0858, 1], toward: [0, 0.9], angle: -180 },
      { from: [0.5, 0], to: [0.9142, 1], toward: [1, 0.9], angle: -180, with: true },
      { from: [0.5, 0], to: [0.5, 1], toward: [1, 0.5], angle: 180 },
      { from: [0.4, 0], to: [0.4, 1], toward: [0, 0.8], angle: -86, only: 'left' },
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
    creases: [{ from: [0.66, 0], to: [1, 0.34], toward: [1, 0], angle: 148 }],
    view: { rx: 0, ry: 0, rz: -3, x: 0, y: 0.3, s: 1 },
    pad: 1,
    pace: 0.45,
  },
} as const satisfies Record<string, PoseDef>;
export type { Crease } from './origami';
