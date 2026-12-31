import { afterEach, describe, expect, it } from 'vitest';
import { POSE_NAMES, POSES, useDraft } from '../src/lab/models';
import { buildDef, build, type Crease, type PoseDef, type V2 } from '../src/ui/buddy/origami';
import { BuddyMotion } from '../src/ui/buddy/character';
import { positions } from '../src/ui/buddy/sculpt';
import { isShape, moveItem, normalize, otherSide, parseDrafts, snap, toTypeScript } from '../src/lab/editor/draft';
import { frameOf, lyingAfter, patternAfter } from '../src/lab/editor/sheet';
import { isPoseDef } from '../src/lab/validate';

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

  it('keeps folding a held buddy when an edit adds or removes a crease', () => {
    const base = normalize(POSES.dogear);
    const other = { from: [0, 0.3], to: [0.3, 0], toward: [0, 0], angle: 90 } as const;
    for (const reduced of [true, false]) for (const at of [1, 0.4, null]) {
      useDraft('dogear', null);
      const m = new BuddyMotion({ mood: 'clear', reduced });
      m.hold('dogear', at);
      for (const creases of [[...base.creases, other], []]) {
        useDraft('dogear', { ...base, creases });
        m.hold('dogear', at);
        const { name, angles } = m.step(0).paper;
        expect(angles.length === build(name).steps.length && angles.every(Number.isFinite), `${reduced} ${at} ${angles}`).toBe(true);
      }
    }
  });

  it('writes creases and sculptures as TypeScript', () => {
    expect(toTypeScript('dogear', normalize(POSES.dogear))).toContain("{ from: [0.68, 1], to: [1, 0.68], toward: [1, 1], angle: 158");
    const crane = toTypeScript('crane', normalize(POSES.crane));
    expect(crane).toContain('export const CRANE: SculptDef = {');
    expect(crane).toContain(`"B'": [`);
    expect(crane).toContain('sculpt: CRANE,');
  });

  it('puts the moving side across the crease, on the sheet', () => {
    const cases = [{ from: [0.8, 0.6], to: [1, 0.4], toward: [0.1, 1] }, ...Object.values(POSES).flatMap((p) => p.creases)] as Crease[];
    for (const c of cases) {
      const side = ([x, y]: V2) => Math.sign((c.to[0] - c.from[0]) * (y - c.from[1]) - (c.to[1] - c.from[1]) * (x - c.from[0]));
      const p = otherSide(c);
      expect(side(p), JSON.stringify(c)).toBe(-side(c.toward));
      expect(p.every((v) => v >= 0 && v <= 1)).toBe(true);
    }
  });

  it('moves list items and snaps points', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(snap([0.51, 0.49], [[0.5, 0.5]], 0.025)).toEqual([0.5, 0.5]);
    expect(snap([0.51, 0.3], [], 0.025, 1 / 16)).toEqual([0.5, 0.3125]);
  });
});

/** Runs the copied snippet the way models.ts would: the sculpture's constant, then the entry that uses it. */
function pasted(name: string, def: PoseDef): PoseDef {
  const code = toTypeScript(name, def).replace(/^export const (\w+): SculptDef =/m, 'const $1 =');
  const at = code.search(/^\/\/ src\//m);
  const models = new Function(`${code.slice(0, at)}\nreturn {\n${code.slice(at)}\n};`)() as Record<string, PoseDef>;
  expect(Object.keys(models)).toEqual([name]);
  return models[name]!;
}

/** Changes a definition the way the editor's controls do. */
function edited(def: PoseDef): PoseDef {
  if (!def.sculpt) {
    const [first, ...rest] = def.creases;
    const extra = { from: [0.1234, 0] as V2, to: [0, 0.3] as V2, toward: [0, 0] as V2, angle: -12.5, only: 'left' as const, note: `It's "sharp" \\ here\nand there` };
    return { ...def, creases: [...(first ? [{ ...first, to: [0.9142, 0.3333] as V2, with: undefined }] : []), ...rest, extra] };
  }
  const sc = def.sculpt;
  const [name, at] = Object.entries(sc.verts)[1]!;
  const steps = sc.steps.map((s, i) => (i ? s : { ...s, note: `Don't`, pop: true, ease: undefined, bounce: 0.35, view: { ...s.view, rx: -7.25, orbit: true } }));
  const fold = { set: [name], axis: Object.keys(sc.verts).slice(2, 4) as [string, string], angle: 33, land: { above: Object.keys(sc.panels).slice(0, 1) } };
  return { ...def, sculpt: { ...sc, verts: { ...sc.verts, [name]: [at[0], 0.4321] }, steps: [...steps, { note: 'New', ops: [fold, { to: { [name]: [0.1, -0.2, 0.3] }, arc: 0 }] }] } };
}

describe('Copy as TypeScript', () => {
  it.each(POSE_NAMES)('gives back the definition of %s, as shipped and once edited', (name) => {
    const def = normalize(POSES[name]);
    expect(pasted(name, def)).toEqual(def);
    const next = edited(def);
    expect(next).not.toEqual(def);
    expect(pasted(name, next)).toEqual(next);
  });

  it('keeps every field the shipped models set', () => {
    for (const name of POSE_NAMES) expect(Object.keys(normalize(POSES[name])).sort(), name).toEqual(Object.keys(POSES[name]).sort());
  });
});

describe('stored drafts', () => {
  const store = (x: unknown) => parseDrafts(JSON.stringify(x));

  it('reads back every model, edited or not', () => {
    for (const name of POSE_NAMES) {
      const def = edited(normalize(POSES[name]));
      expect(store({ [name]: def })[name]).toEqual(JSON.parse(JSON.stringify(def)));
    }
  });

  it('drops anything that is not a model and keeps the rest', () => {
    const good = normalize(POSES.dogear);
    const crane = normalize(POSES.crane);
    for (const text of [null, '', '{', 'null', '5', '"x"', '[]', '[1,2]']) expect(parseDrafts(text)).toEqual({});
    const bad = [
      null, 5, 'x', [], {}, { ...good, creases: null }, { ...good, creases: [null] }, { ...good, creases: [{ ...good.creases[0], from: [0.5] }] },
      { ...good, creases: [{ ...good.creases[0], angle: '90' }] }, { ...good, creases: [{ ...good.creases[0], only: 'up' }] }, { ...good, view: undefined }, { ...good, view: { rx: 0 } }, { ...good, pad: null },
      { ...crane, sculpt: {} }, { ...crane, sculpt: { ...crane.sculpt, verts: { A: [0, null] } } }, { ...crane, sculpt: { ...crane.sculpt, panels: { p: ['A'] } } },
      { ...crane, sculpt: { ...crane.sculpt, steps: [{ note: 'x', ops: [{}] }] } }, { ...crane, sculpt: { ...crane.sculpt, steps: [{ note: 'x', ops: [{ to: { A: [0, 0] } }] }] } }, { ...crane, sculpt: { ...crane.sculpt, steps: [{ ops: [] }] } },
    ];
    for (const def of bad) expect(store({ dogear: def, peek: good }), JSON.stringify(def)).toEqual({ peek: good });
  });

  it('whatever it lets through either folds or says why not', () => {
    // Break each value of each model in turn: what still counts as a model must be safe to fold and to export.
    for (const name of ['plane', 'helmet'] as const) {
      const def = normalize(POSES[name]);
      const paths: (string | number)[][] = [];
      const walk = (v: unknown, at: (string | number)[]) => {
        if (at.length) paths.push(at);
        if (v && typeof v === 'object') for (const k of Object.keys(v)) walk((v as Record<string, unknown>)[k], [...at, k]);
      };
      walk(def, []);
      for (const [n, path] of paths.entries()) {
        const copy = structuredClone(def) as unknown as Record<string, unknown>;
        const last = path[path.length - 1]!;
        const parent = path.slice(0, -1).reduce((o, k) => o[k] as Record<string, unknown>, copy);
        parent[last] = [null, 'nope', 0, [], {}, -1e9][n % 6];
        const back = store({ [name]: copy })[name];
        if (!back) continue;
        expect(() => toTypeScript(name, back)).not.toThrow();
        try {
          buildDef(back, name);
        } catch (e) {
          expect((e as Error).message, path.join('.')).toMatch(new RegExp(`^(sculpt|${name}): `));
        }
      }
    }
  });

  it('accepts the shipped models as they are', () => {
    for (const name of POSE_NAMES) expect(isPoseDef(normalize(POSES[name])), name).toBe(true);
  });
});

describe('the crease sheet', () => {
  const near = (p: V2, q: V2) => Math.hypot(p[0] - q[0], p[1] - q[1]);

  it('carries every crease point to the unfolded sheet and back', () => {
    for (const name of POSE_NAMES) {
      const def = POSES[name];
      for (const [k, c] of def.creases.entries()) {
        const f = frameOf(def, k)!;
        for (const p of [c.from, c.to, c.toward]) expect(near(f.toLying(f.toSheet(p)), p), `${name} ${k}`).toBeLessThan(1e-9);
        // The line is drawn where the engine creases the unfolded sheet.
        const st = buildDef(def).steps.filter((step) => !step.soft)[k]!;
        const ends = [st.a, st.b].map(([x, y]): V2 => [(x - 3.5) / 17, (y - 3.5) / 17]);
        for (const p of [f.toSheet(c.from), f.toSheet(c.to)]) expect(Math.min(...ends.map((e) => near(e, p))), `${name} ${k}`).toBeLessThan(1e-9);
      }
    }
  });

  it('mirrors a crease made on paper that has been turned over', () => {
    // The plane's wings: written on the left, where the right half lies once the body is folded shut.
    const [left, right] = [frameOf(POSES.plane, 7)!, frameOf(POSES.plane, 8)!];
    expect(near(left.toSheet([0, 0.8]), [0, 0.8])).toBeLessThan(1e-9);
    expect(near(right.toSheet([0, 0.8]), [1, 0.8])).toBeLessThan(1e-9);
    expect(near(right.toSheet([0.4, 1]), [0.6, 1])).toBeLessThan(1e-9);
  });

  it('gives no frame for a crease that does not fold, and still draws the paper', () => {
    const broken: PoseDef = { ...POSES.dogear, creases: [{ from: [0.5, 0.5], to: [0.5, 0.5], toward: [1, 1], angle: 90 }] };
    expect(frameOf(broken, 0)).toBeNull();
    expect(frameOf(POSES.flat, 0)).toBeNull();
    expect(patternAfter(broken, 1)).toHaveLength(1);
    expect(lyingAfter(broken, 1)).toHaveLength(1);
  });
});
