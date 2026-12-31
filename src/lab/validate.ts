/*
  What the buddy lab checks before it folds a hand-made draft. The product's models are typed data that tests
  fold, so the engine trusts them; a draft typed into the editor or loaded from storage is checked here first.
*/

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
