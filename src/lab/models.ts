import craneMemory from './crane-memory.json';
import { MODELS } from '../ui/buddy/models';
import { buildDef, defineModel, type PoseDef, type PoseName } from '../ui/buddy/origami';
import { CRANE } from './crane';
import { BOAT, BUTTERFLY, HELMET, LOTUS } from './folded';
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
  hat: {
    label: 'Hat',
    creases: [
      { from: [0.5, 0], to: [0, 0.5], toward: [0, 0], angle: -180, note: 'Fold both top corners behind' },
      { from: [0.5, 0], to: [1, 0.5], toward: [1, 0], angle: -180, with: true },
      { from: [0, 0.84], to: [1, 0.84], toward: [0.5, 1], angle: 180, note: 'Turn the brim up' },
    ],
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0.6, s: 1.05 },
    pad: 0,
    faceless: true,
  },
  crane: {
    label: 'Crane',
    flies: true,
    creases: [],
    // Its crease memory is sampled at build time (pnpm buddy:crane-memory), so the lab does not work it out on load.
    sculpt: { ...CRANE, memory: craneMemory },
    // A sculpture turns by its own views (see sculpt.ts); this one only places the pencil's marks.
    view: { rx: -22, ry: 55, rz: 0, x: 0, y: 0, s: 1 },
    pad: 0,
    faceless: true,
    pace: 0.5,
  },
  boat: BOAT,
  helmet: HELMET,
  lotus: LOTUS,
  butterfly: BUTTERFLY,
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
