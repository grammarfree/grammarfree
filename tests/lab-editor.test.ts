import { afterEach, describe, expect, it } from 'vitest';
import { POSES } from '../src/lab/models';
import { buildDef, build, type PoseDef } from '../src/ui/buddy/origami';
import { useDraft } from '../src/lab/models';
import { positions } from '../src/ui/buddy/sculpt';
import { isShape, moveItem, normalize, snap, toTypeScript } from '../src/lab/editor/draft';

afterEach(() => useDraft('dogear', null));

describe('editor drafts', () => {
  it('normalizes a sculpture into plain data that builds the same shape', () => {
    const crane: PoseDef = POSES.crane;
    const plain = normalize(crane);
    expect(plain.sculpt!.steps.flatMap((s) => s.ops).every((o) => isShape(o) || Array.isArray(o.set))).toBe(true);
    expect(JSON.parse(JSON.stringify(plain))).toEqual(plain);
    const a = buildDef(crane).sculpt!;
    const b = buildDef(plain).sculpt!;
    const all = (s: typeof a) => positions(s, s.ops.map(() => 1));
    expect(all(b)).toEqual(all(a));
  });

  it('swaps a model in memory and puts the shipped one back', () => {
    const before = build('dogear');
    const base = normalize(POSES.dogear);
    const draft = { ...base, creases: [{ ...base.creases[0]!, angle: 90 }] };
    useDraft('dogear', draft);
    expect(build('dogear')).not.toBe(before);
    expect(build('dogear').steps[0]!.angle).toBe(90);
    useDraft('dogear', null);
    expect(build('dogear').steps[0]!.angle).toBe(158);
  });

  it('writes creases and sculptures as TypeScript', () => {
    expect(toTypeScript('dogear', normalize(POSES.dogear))).toContain("{ from: [0.68, 1], to: [1, 0.68], toward: [1, 1], angle: 158 }");
    const crane = toTypeScript('crane', normalize(POSES.crane));
    expect(crane).toContain('export const CRANE: SculptDef = {');
    expect(crane).toContain(`"B'": [`);
    expect(crane).toContain('sculpt: CRANE,');
  });

  it('moves list items and snaps points', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(snap([0.51, 0.49], [[0.5, 0.5]], 0.025)).toEqual([0.5, 0.5]);
    expect(snap([0.51, 0.3], [], 0.025, 1 / 16)).toEqual([0.5, 0.3125]);
  });
});
