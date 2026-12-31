/*
  What the buddy lab checks before it folds a hand-made draft. The product's models are typed data that tests
  fold, so the engine trusts them; a draft typed into the editor or loaded from storage is checked here first.
*/

import type { PoseDef } from '../ui/buddy/origami';
import type { NamedEase, SculptDef, StepEase } from '../ui/buddy/sculpt';

/** The curves a step can name; a four-number bezier `[x1, y1, x2, y2]` is any other. */
export const STEP_EASES = ['crease', 'settle', 'linear', 'in', 'out', 'inOut', 'pop'] as const satisfies readonly NamedEase[];

/** Throws unless `e` names a curve or is a bezier whose x handles stay in 0..1 (so time still runs forward). */
export function checkEase(e: unknown): asserts e is StepEase {
  if (typeof e === 'string' && (STEP_EASES as readonly string[]).includes(e)) return;
  if (Array.isArray(e) && e.length === 4 && e.every((x) => typeof x === 'number' && Number.isFinite(x)) && e[0] >= 0 && e[0] <= 1 && e[2] >= 0 && e[2] <= 1) return;
  throw new Error(`sculpt: ease must be one of ${STEP_EASES.join(', ')} or [x1, y1, x2, y2] with x1 and x2 in 0..1`);
}

/** Throws on a step whose curve, bounce or time the engine cannot play. */
export function checkSculpt(def: SculptDef) {
  for (const s of def.steps) {
    if (s.ease !== undefined) checkEase(s.ease);
    if (s.bounce !== undefined && !(Number.isFinite(s.bounce) && s.bounce >= 0 && s.bounce <= 1)) throw new Error('sculpt: bounce must be between 0 and 1');
    if (s.time !== undefined && !(Number.isFinite(s.time) && s.time > 0)) throw new Error('sculpt: time must be over 0');
  }
}

// ---- The shape of stored data ------------------------------------------------------------------

type Is = (x: unknown) => boolean;
const num: Is = (x) => typeof x === 'number' && Number.isFinite(x);
const text: Is = (x) => typeof x === 'string';
const flag: Is = (x) => typeof x === 'boolean';
const list = (is: Is): Is => (x) => Array.isArray(x) && x.every(is);
const tuple = (n: number, is: Is): Is => (x) => Array.isArray(x) && x.length === n && x.every(is);
const oneOf = (...values: unknown[]): Is => (x) => values.includes(x);
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const record = (is: Is): Is => (x) => isObject(x) && Object.values(x).every(is);
/** An object with every field of `need` and, where they are set, those of `may`. */
const shape = (need: Record<string, Is>, may: Record<string, Is> = {}): Is => (x) =>
  isObject(x) && Object.entries(need).every(([k, is]) => is(x[k])) && Object.entries(may).every(([k, is]) => x[k] === undefined || is(x[k]));

const point = tuple(2, num);
const names = list(text);
const crease = shape({ from: point, to: point, toward: point, angle: num }, { with: flag, only: (x) => oneOf('left', 'right')(x) || list(point)(x), roll: num, within: list(point), note: text });
const foldOp = shape({ set: names, axis: tuple(2, text), angle: num }, { stack: record(num), land: (x) => shape({ above: names })(x) || shape({ below: names })(x) });
const shapeOp = shape({ to: record(tuple(3, num)) }, { arc: num, via: list(record(tuple(3, num))), loosen: num, stack: record(num), ride: record(names) });
const step = shape(
  { note: text, ops: list((x) => (isObject(x) && 'to' in x ? shapeOp(x) : foldOp(x))) },
  { pop: flag, ease: (x) => text(x) || tuple(4, num)(x), bounce: num, time: num, view: shape({}, { rx: num, ry: num, rz: num, pre: num, orbit: flag, x: num, y: num, s: num }) },
);
const pose = shape(
  { creases: list(crease), view: shape({ rx: num, ry: num, rz: num, x: num, y: num, s: num }, { pre: num, tilt: shape({ axis: num, by: num }) }), pad: num },
  {
    sculpt: shape({ verts: record(point), panels: record((x) => names(x) && (x as unknown[]).length >= 3), steps: list(step) }, { doubled: names }),
    label: text,
    faceless: flag,
    flies: flag,
    pace: num,
    exit: flag,
    props: list(oneOf('magnifier', 'ideas')),
  },
);

/**
 * Whether `x` has the shape of a model, so the editor and the engine can read every field they expect. It may still
 * not fold (an unknown vertex, a crease that moves nothing): `useDraft` finds that out by folding it.
 */
export const isPoseDef = (x: unknown): x is PoseDef => pose(x);
