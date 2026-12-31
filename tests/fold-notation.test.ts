import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileNotation, formatNotation, replaceLines, replaceStepText, sliceLines, stepAtLine, stepStarts, stepText, tokenizeLine } from '../src/lab/editor/notation';
import { sculptToTypeScript } from '../src/lab/editor/draft';
import { normalize } from '../src/lab/editor/draft';
import { POSES } from '../src/lab/models';

import { buildSculpt, renderSculpt } from '../src/ui/buddy/sculpt';

const crane = normalize(POSES.crane).sculpt!;
const text = readFileSync('docs/examples/crane.fold.txt', 'utf8');

describe('fold notation steps as text', () => {
  const full = formatNotation(crane)!;
  const n = crane.steps.length;

  it('slices each step, and the slices cover every step line', () => {
    const starts = stepStarts(full);
    expect(starts).toHaveLength(n);
    for (let i = 0; i < n; i++) expect(stepText(full, i)!.split('\n')[0]).toBe(full.split('\n')[starts[i]! - 1]);
    expect(stepText(full, n)).toBeNull();
  });

  it('puts a step back unchanged', () => {
    for (let i = 0; i < n; i++) expect(replaceStepText(full, i, stepText(full, i)!)).toBe(full);
  });

  it('replaces one step and leaves the others alone', () => {
    const edited = replaceStepText(full, 1, stepText(full, 1)!.replace(/^(\S+)/, '$1'));
    expect(edited).toBe(full);
    const grown = replaceStepText(full, 0, stepText(full, 0) + '\n# note');
    expect(stepText(grown, 1)).toBe(stepText(full, 1));
    expect(grown.split('\n').length).toBe(full.split('\n').length + 1);
  });

  it('keeps a step\'s lines while its header is broken', () => {
    const before = stepText(full, 0)!;
    const len = before.split('\n').length;
    // Typing over the `step` word makes the lines stop being a step; a held range still finds them.
    const broken = replaceLines(full, 1, len, before.replace(/^(\s*)step/, '$1ste'));
    expect(stepText(broken, 0)).not.toBe(sliceLines(broken, 1, len));
    expect(sliceLines(broken, 1, len)).toMatch(/^\s*ste\b/);
    const fixed = replaceLines(broken, 1, len, before);
    expect(fixed).toBe(full);
  });

  it('ignores a step that is not there', () => {
    expect(replaceStepText(full, 99, 'x')).toBe(full);
  });
});

describe('fold notation', () => {
  it('reproduces the shipped crane at all five stops, including layer lifts and final rendering', () => {
    const compiled = compileNotation(text, crane);
    expect(compiled.steps).toEqual(crane.steps);
    const actual = buildSculpt(compiled), expected = buildSculpt(POSES.crane.sculpt!);
    expect(actual.lift).toEqual(expected.lift);
    expect(actual.ops).toEqual(expected.ops);
    expect(actual.views).toEqual(expected.views);
    for (let i = 0; i <= 5; i++) {
      expect(renderSculpt(actual, Array.from({ length: 5 }, (_, j) => j < i ? 1 : 0))).toEqual(renderSculpt(expected, Array.from({ length: 5 }, (_, j) => j < i ? 1 : 0)));
    }
    expect(compileNotation(formatNotation(crane)!, crane).steps).toEqual(crane.steps);
  });
  it('reports unknown vertices and panels on their source lines', () => {
    expect(() => compileNotation('step "x"\n fold A:missing 90 move B', crane)).toThrow('Line 2: Unknown vertex "missing"');
    expect(() => compileNotation('step "x"\n fold A:C 90 move B above missing', crane)).toThrow('Line 2: Unknown panel "missing"');
  });
  it('does not format shape operations as folds', () => {
    expect(formatNotation({ ...crane, steps: [{ note: 'shape', ops: [{ to: { A: [0, 0, 1] } }] }] })).toBeNull();
  });
  it('omits undefined view fields and still writes orbit true and false', () => {
    const step = { note: 'turn', ops: [{ axis: ['A', 'C'] as [string, string], angle: 90, set: ['B'] }] };
    const text = (view: { orbit?: boolean; rx?: number }) => formatNotation({ ...crane, steps: [{ ...step, view }] });
    expect(text({ orbit: undefined })).toBe('step "turn"\n  fold A:C +90 move B');
    expect(text({ rx: 1, orbit: undefined })).toBe('step "turn"\n  fold A:C +90 move B\n  view rx=1');
    expect(text({ orbit: true })).toContain('orbit=true');
    expect(text({ orbit: false })).toContain('orbit=false');
    expect(text({ orbit: true })).not.toContain('undefined');
    expect(text({ orbit: false })).not.toContain('undefined');
  });
});

describe('step motion in notation', () => {
  const step = { note: 'turn', ops: [{ axis: ['A', 'C'] as [string, string], angle: 90, set: ['B'] }] };
  const text = (extra: object) => formatNotation({ ...crane, steps: [{ ...step, ...extra }] })!;

  it('writes and reads ease and bounce, and still reads pop', () => {
    expect(text({ ease: 'out' })).toBe('step "turn" ease=out\n  fold A:C +90 move B');
    expect(text({ ease: [0.3, 1.2, 0.5, 1], bounce: 0.5 })).toContain('step "turn" ease=bezier(0.3,1.2,0.5,1) bounce=0.5');
    for (const extra of [{ pop: true }, { ease: 'inOut' }, { ease: [0.3, 1.2, 0.5, 1] }, { bounce: 0.25 }, { time: 0.6 }, { ease: 'crease', time: 2 }, { pop: true, bounce: 0 }]) {
      expect(compileNotation(text(extra), crane).steps[0]).toEqual({ ...step, ...extra });
    }
    expect(compileNotation('step "x" pop\n fold A:C 90 move B', crane).steps[0]!.pop).toBe(true);
  });

  it('rejects bad motion on its line', () => {
    const bad = (header: string) => () => compileNotation(`${header}\n fold A:C 90 move B`, crane);
    expect(bad('step "x" ease=wobble')).toThrow('Line 1: ease must be');
    expect(bad('step "x" ease=bezier(2,0,0.5,1)')).toThrow('Line 1: ease must be');
    expect(bad('step "x" ease=bezier(0.2,0,0.5)')).toThrow('Line 1: ease must be');
    expect(bad('step "x" bounce=2')).toThrow('Line 1: bounce must be');
    expect(bad('step "x" time=0')).toThrow('Line 1: time must be');
    expect(bad('step "x" ease=out ease=in')).toThrow('Line 1: Invalid step option');
    expect(bad('step "x" sparkle')).toThrow('Line 1: Invalid step option');
  });

  it('writes motion into the TypeScript', () => {
    const ts = sculptToTypeScript('X', { ...crane, steps: [{ ...step, ease: [0.3, 1.2, 0.5, 1], bounce: 0.4 }, { ...step, ease: 'out', time: 0.6 }] });
    expect(ts).toContain('time: 0.6,');
    expect(ts).toContain('ease: [0.3, 1.2, 0.5, 1],');
    expect(ts).toContain('bounce: 0.4,');
    expect(ts).toContain("ease: 'out',");
  });
});

describe('notation highlighting', () => {
  it('keeps every character and names what each piece is', () => {
    for (const line of text.split('\n').concat(['', '  # a note', 'step "x" ease=bezier(0.3,1.2,0.5,1) bounce=0.5', 'wat is this'])) {
      expect(tokenizeLine(line).map((t) => t.text).join('')).toBe(line);
    }
    const kinds = (line: string) => tokenizeLine(line).filter((t) => t.kind !== 'space' && t.kind !== 'punct').map((t) => `${t.kind}:${t.text}`);
    expect(kinds('  fold A:N1 -180 move Mab,Hs1 below neckRoot')).toEqual(['kw:fold', 'vertex:A', 'vertex:N1', 'num:-180', 'kw:move', 'vertex:Mab', 'vertex:Hs1', 'kw:below', 'panel:neckRoot']);
    expect(kinds('step "Reverse" ease=out bounce=0.5')).toEqual(['kw:step', 'str:"Reverse"', 'key:ease', 'val:out', 'key:bounce', 'num:0.5']);
    expect(kinds('  view rx=-6 orbit=true')).toEqual(['kw:view', 'key:rx', 'num:-6', 'key:orbit', 'val:true']);
    expect(kinds('nonsense')).toEqual(['bad:nonsense']);
  });

  it('finds the lines of each step', () => {
    const t = 'step "a"\n  fold A:C 90 move B\nstep "b"\n  fold A:C 90 move B\n';
    expect(stepStarts(t)).toEqual([1, 3]);
    expect(stepAtLine(t, 2)).toEqual({ index: 0, from: 1, to: 2 });
    expect(stepAtLine(t, 4)).toEqual({ index: 1, from: 3, to: 5 });
    expect(stepAtLine('# hi\nstep "a"', 1)).toBeNull();
  });
});
