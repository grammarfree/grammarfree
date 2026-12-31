import { MODELS } from '../ui/buddy/models';
import { buildDef, defineModel, type PoseDef, type PoseName } from '../ui/buddy/origami';
import { BOAT, BUTTERFLY, FUJI } from './folded';
import { CAT, CICADA, CRANE, CUP, HELMET, MASU, PINWHEEL, SWAN } from './recipes';
import { checkSculpt } from './validate';

export const LAB_MODELS = {
  dogear: {
    label: 'Dog-ear',
    creases: [{ from: [0.68, 1], to: [1, 0.68], toward: [1, 1], angle: 158, note: 'Turn the corner over' }],
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    pad: 1,
  },
  peek: {
    label: 'Corner peek',
    creases: [{ from: [0.7, 1], to: [1, 0.7], toward: [1, 1], angle: 62, note: 'Lift the corner' }],
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    pad: 1,
    pace: 0.4,
  },
  plane: {
    label: 'Paper plane',
    flies: true,
    creases: [
      { from: [0.5, 0], to: [0.5, 1], toward: [0, 0.5], angle: -180, note: 'Fold it in half' },
      { from: [0.5, 0], to: [0.5, 1], toward: [1, 0.5], angle: -180, only: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], note: 'Open it again: the crease is the middle' },
      { from: [0.5, 0], to: [0, 0.5], toward: [0, 0], angle: -180, note: 'Fold both corners to the middle' },
      { from: [0.5, 0], to: [1, 0.5], toward: [1, 0], angle: -180, with: true },
      { from: [0.5, 0], to: [0.0858, 1], toward: [0, 0.9], angle: -180, note: 'Fold the edges in again' },
      { from: [0.5, 0], to: [0.9142, 1], toward: [1, 0.9], angle: -180, with: true },
      { from: [0.5, 0], to: [0.5, 1], toward: [1, 0.5], angle: -180, note: 'Fold it in half, flaps inside' },
      { from: [0.5, 0], to: [0.38, 1], toward: [0, 0.8], angle: 78, only: 'left', note: 'Open the wings' },
      { from: [0.5, 0], to: [0.38, 1], toward: [0, 0.8], angle: 78, only: 'right', with: true },
    ],
    view: { rx: -10, ry: 65, rz: 45, x: 0, y: 0, s: 1.1 },
    pad: 0,
    faceless: true,
    exit: true,
    pace: 0.45,
  },
  boat: BOAT,
  helmet: HELMET,
  fuji: FUJI,
  butterfly: BUTTERFLY,
  cup: CUP,
  cicada: CICADA,
  cat: CAT,
  pinwheel: PINWHEEL,
  masu: MASU,
  swan: SWAN,
  // The whole crane, every fold of it. The product's own `crane` is a short version of this one, for a few seconds' celebration.
  orizuru: CRANE,
} as const satisfies Record<string, PoseDef>;
export type LabPoseName = keyof typeof MODELS | keyof typeof LAB_MODELS;
export const POSES: Readonly<Record<LabPoseName, PoseDef>> = { ...MODELS, ...LAB_MODELS };
export const POSE_NAMES = Object.keys(POSES) as LabPoseName[];
for (const name of Object.keys(LAB_MODELS) as (keyof typeof LAB_MODELS)[]) defineModel(name, LAB_MODELS[name]);

/**
 * Fold `name` with a draft from the lab's editor instead of its shipped definition, or put the shipped one back
 * (`null`). Throws, leaving the model as it was, when the draft does not fold.
 */
export function useDraft(name: PoseName, def: PoseDef | null) {
  const shipped = POSES[name as LabPoseName];
  if (!def) {
    if (shipped) defineModel(name, shipped);
    return;
  }
  if (def.sculpt) checkSculpt(def.sculpt);
  const next = { flies: shipped?.flies, ...def };
  buildDef(next, name);
  defineModel(name, next);
}
