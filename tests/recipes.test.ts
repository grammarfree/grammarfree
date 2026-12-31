import { describe, expect, it } from 'vitest';
import { Paper } from '../src/lab/paper';
import * as RECIPES from '../src/lab/recipes';
import { SHEET } from '../src/ui/buddy/origami';
import { buildSculpt, positions, renderSculpt, type BuiltSculpt } from '../src/ui/buddy/sculpt';

const models = Object.entries(RECIPES);
const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((x, i) => x - b[i]!));
/** The sheet when step `k` has gone `p` of the way, every step before it done. */
const during = (b: BuiltSculpt, k: number, p: number) => positions(b, b.ops.map((_, i) => (i < k ? 1 : i === k ? p : 0)));

describe('the traditional models', () => {
  it.each(models)('%s: the paper never stretches or tears, all the way through every fold', (_, def) => {
    const b = buildSculpt(def.sculpt!);
    const flat = b.flat;
    // Every two corners of a panel stay as far apart as they are on the flat sheet: paper turns and creases, and does nothing else.
    const pairs = b.panels.flatMap((loop) => loop.flatMap((v, i) => loop.slice(i + 1).map((w) => [v, w, gap(flat[v]!, flat[w]!)] as const)));
    for (const k of b.ops.keys()) {
      for (let s = 0; s <= 10; s++) {
        const pos = during(b, k, s / 10);
        const worst = pairs.reduce((most, [v, w, len]) => Math.max(most, Math.abs(gap(pos[v]!, pos[w]!) - len)), 0) / SHEET.size;
        // At rest it is exact. On the way it may be out by a hair: under half a pixel on a corner buddy, and less than
        // twice that where a leg squeezes in between the crane's layers, which real paper bends to let through.
        expect(worst, `step ${k + 1} (${b.notes[k]}) at ${s / 10}`).toBeLessThan(s % 10 ? (def === RECIPES.CRANE ? 0.018 : 0.006) : 1e-3);
      }
    }
  });

  it('turns a flap about its crease, however high in the pile it lies', () => {
    // The cat's nose is the top of a thick pile. Stood on edge, it used to slide half a unit up the face, off its crease.
    const b = buildSculpt(RECIPES.CAT.sculpt!);
    const k = b.notes.findIndex((n) => n.includes('nose'));
    for (const p of [0.4, 0.45, 0.5, 0.55, 0.6]) {
      const drawn = new Map(renderSculpt(b, b.ops.map((_, i) => (i < k ? 1 : i === k ? p : 0))).map((x) => [x.panel, x.points]));
      const creases = b.edges.flatMap((row, i) => row.flatMap((edge, e) => (edge.other > i && edge.crease?.[0] === k ? [[i, edge.other, b.panels[i]![e]!] as const] : [])));
      expect(creases.length).toBeGreaterThan(0);
      for (const [i, j, v] of creases) expect(gap(drawn.get(i)![b.panels[i]!.indexOf(v)]!, drawn.get(j)![b.panels[j]!.indexOf(v)]!), `at ${p}`).toBeLessThan(0.15);
    }
  });

  it.each(models)('%s: every step says what to do', (_, def) => {
    expect(def.sculpt!.steps.every((s) => s.note)).toBe(true);
  });
});

describe('a sheet of paper', () => {
  const half = { from: [0.5, 0], to: [0.5, 1], toward: [0, 0.5] } as const;

  it('opens a crease the way it was folded, never back through the sheet', () => {
    const b = buildSculpt(new Paper().crease('Fold it in half and open it again', [half]).sculpture());
    // The whole way over and back the flap stays on the viewer's side, and it ends where it began.
    for (let s = 0; s <= 20; s++) expect(Math.min(...during(b, 0, s / 20).map((p) => p[2])), `at ${s / 20}`).toBeGreaterThan(-1e-6);
    for (const [v, p] of during(b, 0, 1).entries()) expect(gap(p, b.flat[v]!)).toBeLessThan(1e-6);
  });

  it.each([['inside', true], ['outside', false]] as const)('puts a point folded %s where it belongs among the layers', (_, inside) => {
    // Fold a square in half, then fold the end of the fold back through both layers.
    const b = buildSculpt(new Paper()
      .fold('Fold it in half', [half])
      .reform('Fold the end back', { folds: [{ from: [0.5, 0.3], to: [0.8, 0] }], inside, still: [0.7, 0.8], loose: true })
      .sculpture());
    const panels = renderSculpt(b, b.ops.map(() => 1));
    // The end of the fold is the corner the two small panels share.
    const tip = b.flat.findIndex((p) => gap(p, [SHEET.x + SHEET.size / 2, SHEET.y, 0]) < 1e-6);
    expect(tip).toBeGreaterThanOrEqual(0);
    const order = panels.map(({ panel }) => (b.panels[panel]!.includes(tip) ? 'end' : 'rest'));
    expect(order).toEqual(inside ? ['rest', 'end', 'end', 'rest'] : ['end', 'rest', 'rest', 'end']);
  });

  it('keeps a folded edge inside when both sides are stood up as walls', () => {
    const edges = [0, 1].map((x) => ({ from: [Math.abs(x - 0.1), 0], to: [Math.abs(x - 0.1), 1], toward: [x, 0.5] }) as const);
    const walls = [0, 1].map((x) => ({ from: [Math.abs(x - 0.3), 0], to: [Math.abs(x - 0.3), 1], toward: [x, 0.5], angle: 90 }) as const);
    const b = buildSculpt(new Paper().fold('Fold both edges in', edges).fold('Stand both sides up', walls).sculpture());
    const at = positions(b, [1, 1]);
    const centre = SHEET.x + SHEET.size / 2;
    for (const side of [-1, 1]) {
      // The wall's two layers: the edge folded in, whose corners were the sheet's own, lies on the inside of the other.
      const wall = b.panels.flatMap((loop, i) => {
        const pts = loop.map((v) => at[v]!);
        const x = pts.map((p) => p[0]);
        if (Math.max(...x) - Math.min(...x) > 1e-6 || Math.sign(x[0]! - centre) !== side) return [];
        const [p, q, r] = pts;
        const [u, v] = [[q![1] - p![1], q![2] - p![2]], [r![1] - p![1], r![2] - p![2]]];
        const lean = Math.sign(u[0]! * v[1]! - u[1]! * v[0]!);
        return [{ hem: loop.some((v) => Math.abs(Math.abs(b.flat[v]![0] - centre) - SHEET.size / 2) < 1e-6), out: side * lean * b.lift[2]![i]! }];
      });
      expect(wall.map((w) => w.hem).sort()).toEqual([false, true]);
      expect(wall.find((w) => w.hem)!.out).toBeLessThan(wall.find((w) => !w.hem)!.out);
    }
  });

  it('refuses creases that would tear it', () => {
    // Three folds that meet inside the sheet: paper folds flat only round an even number of them.
    const c = [0.5, 0.5] as const;
    const torn = new Paper().reform('Tear it', { creases: [[[0.5, 0], c], [[1, 0.5], c], [[0.5, 1], c]], still: [0.2, 0.7] });
    expect(() => torn.sculpture()).toThrow(/tear/);
  });
});
