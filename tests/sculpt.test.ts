import { describe, expect, it } from 'vitest';
import { POSE_NAMES, POSES } from '../src/lab/models';
import { build, EXIT, FoldPlayer, render, SHEET, groupStretch } from '../src/ui/buddy/origami';
import { buildSculpt, EASE_CURVES, fractions, positions, renderSculpt, stepCurve, viewAt, type SculptDef } from '../src/ui/buddy/sculpt';
import { overlap, shadesOf, type Sheetlet } from '../src/ui/buddy/layers';
import { crease, ease as bezierEase, PRESS, settle } from '../src/ui/buddy/motion';
import { checkEase, checkSculpt } from '../src/lab/validate';
import { foldAtTime, HOLD_FOLD, PER_FOLD, timeAt, timelineOf } from '../src/lab/playback';

const SCULPTURES = POSE_NAMES.filter((n) => POSES[n].sculpt);
const area = (pts: readonly (readonly [number, number])[]) => Math.abs(pts.reduce((a, [x, y], i) => a + x * pts[(i + 1) % pts.length]![1] - pts[(i + 1) % pts.length]![0] * y, 0)) / 2;

describe('sculptures', () => {
  it('include the crane, whose neck and tail no straight fold can make', () => {
    expect(SCULPTURES).toContain('crane');
  });

  it('cut the square into panels that tile it, with every edge shared (no gaps, no cracks)', () => {
    for (const name of SCULPTURES) {
      const def = POSES[name].sculpt!;
      const b = buildSculpt(def);
      const total = b.panels.reduce((a, loop) => a + area(loop.map((v) => [def.verts[b.names[v]!]![0], def.verts[b.names[v]!]![1]] as const)), 0);
      expect(total, `${name} covers the square`).toBeCloseTo(1, 6);
      // Every edge belongs to two panels, except the sheet's own edge, which belongs to one.
      const edges = new Map<string, number>();
      for (const loop of b.panels) {
        for (let i = 0; i < loop.length; i++) {
          const a = loop[i]!;
          const c = loop[(i + 1) % loop.length]!;
          const key = a < c ? `${a}-${c}` : `${c}-${a}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      for (const [key, n] of edges) {
        const [a, c] = key.split('-').map(Number) as [number, number];
        const pa = def.verts[b.names[a]!]!;
        const pc = def.verts[b.names[c]!]!;
        const onSide = [0, 1].some((k) => [0, 1].some((side) => pa[k] === side && pc[k] === side));
        expect(n, `${name} edge ${b.names[a]}-${b.names[c]}`).toBe(onSide ? 1 : 2);
      }
      const used = new Set(b.panels.flat());
      expect(used.size, `${name} uses every vertex`).toBe(b.names.length);
    }
  });

  it('lie as a plain square when flat, and draw finite panels at every stage', () => {
    for (const name of SCULPTURES) {
      const f = build(name);
      const flat = render(f, f.steps.map(() => 0), 0);
      expect(flat.reduce((a, p) => a + area(p.points), 0), name).toBeCloseTo(SHEET.size ** 2, 4);
      expect(flat.every((p) => p.front), name).toBe(true);
      for (let k = 0; k <= f.steps.length * 4; k++) {
        const t = k / 4;
        const angles = f.steps.map((_, i) => Math.min(1, Math.max(0, t - i)));
        for (const p of render(f, angles, 1)) {
          for (const x of [...p.points.flat(), p.light, p.z]) expect(Number.isFinite(x), `${name} at ${t}`).toBe(true);
          for (const [x, y] of p.points) expect(Math.abs(x - 12) < 18 && Math.abs(y - 12) < 18, `${name} at ${t} stays in frame`).toBe(true);
        }
      }
    }
  });

  it('never tear: panels that share an edge draw it in the same place', () => {
    for (const name of SCULPTURES) {
      const b = build(name).sculpt!;
      for (const t of [0.15, 0.4, 0.7, 1.3, 2.5, 3.6, b.ops.length]) {
        const angles = b.ops.map((_, i) => Math.min(1, Math.max(0, t - i)));
        const pos = positions(b, angles);
        const drawn = renderSculpt(b, angles);
        // The projection is per vertex, so any vertex shared by two panels is drawn at one point in both.
        const seen = new Map<number, string>();
        for (const piece of drawn) {
          for (const [k, v] of b.panels[piece.panel]!.entries()) {
            const [x, y] = piece.points[k]!;
            const at = `${x.toFixed(2)},${y.toFixed(2)}`;
            // Lifting layers apart nudges a vertex along its panel's normal; shared vertices stay within a hair.
            const prev = seen.get(v);
            if (prev) {
              const [px, py] = prev.split(',').map(Number) as [number, number];
              expect(Math.hypot(px - x, py - y), `${name} at ${t}`).toBeLessThan(0.6);
            } else seen.set(v, at);
            expect(Number.isFinite(pos[v]![0])).toBe(true);
          }
        }
      }
    }
  });

  it('fold the crane the classic way and end with the silhouette of one', () => {
    const def = POSES.crane.sculpt!;
    expect(def.steps.map((s) => s.note.toLowerCase()).join('|')).toMatch(/corner to corner.*narrow.*reverse-fold the neck.*head.*wings/);
    const b = buildSculpt(def);
    const at = (n: string) => b.names.indexOf(n);
    const p = positions(b, b.ops.map(() => 1));
    // The sculpture is built lying on the sheet; its first view stands it upright (a turn about z), which is what 'up' means here.
    const turn = ((b.views[b.views.length - 1]!.pre ?? 0) * Math.PI) / 180;
    const stand = (n: string) => {
      const [x, y] = [p[at(n)]![0] - 12, p[at(n)]![1] - 12];
      return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)] as const;
    };
    const up = (n: string) => -stand(n)[1];
    // Neck and tail rise above the body (screen y is down); the head tip sits near the top of the neck.
    expect(up('H2')).toBeGreaterThan(up('N1'));
    expect(up('C')).toBeGreaterThan(up('N3'));
    // The head is turned forward of the neck's top: a beak.
    expect(Math.abs(stand('A')[0] - stand('H2')[0])).toBeGreaterThan(0.5);
    // The wings spread to opposite sides of the body, each away from the other: the near layer's wing towards the eye.
    const z = (n: string) => p[at(n)]![2];
    expect(z('B')).toBeGreaterThan(3);
    expect(z("B'")).toBeLessThan(-3);
    // Neck and tail are on opposite ends of the body.
    expect(Math.sign(stand('A')[0] - stand('X1')[0])).not.toBe(Math.sign(stand('C')[0] - stand('X3')[0]));
  });
});

describe('fold timing', () => {
  const play = (p: FoldPlayer) => {
    const times: number[] = [];
    let t = 0;
    p.onSettle = () => times.push(t);
    while (!p.resting && t < 20) {
      p.step(1 / 60);
      t += 1 / 60;
    }
    return { times, t };
  };

  it('plays consecutive fold groups at their authored pace', () => {
    const p = new FoldPlayer('flat');
    p.set('crane');
    const { times } = play(p);
    const pace = POSES.crane.pace ?? 0.32;
    expect(times.length).toBeGreaterThan(3);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!, `fold ${i}`).toBeCloseTo(pace * groupStretch('crane')[i]!, 1);
  });

  it('opens a departing celebration in about half a second, its folds overlapping', () => {
    const p = new FoldPlayer('plane');
    p.set('flat');
    const { times } = play(p);
    expect(times.length).toBeGreaterThan(1);
    expect(times[times.length - 1]).toBeLessThan(EXIT + 0.05);
    expect(p.current).toBe('flat');
  });

  it('keeps the folds moving until the model rests', () => {
    const p = new FoldPlayer('flat');
    p.set('crane');
    let still = 0;
    let prev = p.angles().join();
    for (let i = 0; i < 60 * 8; i++) {
      p.step(1 / 60);
      const now = p.angles().join();
      if (now === prev && !p.resting) still++;
      prev = now;
    }
    expect(still).toBe(0);
  });
});

describe('fold playback', () => {
  const crane = () => buildSculpt(POSES.crane.sculpt!);
  const edgeNames = (b: ReturnType<typeof crane>, progress: number[]) => {
    const shown = new Set<string>();
    for (const piece of renderSculpt(b, progress)) {
      const loop = b.panels[piece.panel]!;
      piece.seams.forEach((on, e) => on && shown.add([b.names[loop[e]!], b.names[loop[(e + 1) % loop.length]!]].sort().join('-')));
    }
    return shown;
  };

  it('keeps a crease visible once its fold has gone, through the hinge, its settle and the next folds', () => {
    const b = crane();
    // The first fold's crease runs down the diagonal: every panel edge on it, in both halves.
    const spine = ['A-H1', 'H1-X1', 'X1-X3', 'C-X3'];
    for (const t of [0.15, 0.5, 0.85, 0.999, 1]) for (const e of spine) expect(edgeNames(b, [t, 0, 0, 0, 0]), `step 1 at ${t}: ${e}`).toContain(e);
    // After it settles (progress 1) and while the next steps play, the folded crease stays.
    for (const progress of [[1, 0.3, 0, 0, 0], [1, 1, 0, 0, 0], [1, 1, 0.5, 0, 0], [1, 1, 1, 1, 1]]) for (const e of spine) expect(edgeNames(b, progress), `${progress}: ${e}`).toContain(e);
    // The kite's creases, once folded, also stay when their step lands.
    for (const e of ['K2-N1', 'H2-K2', 'A-H2']) expect(edgeNames(b, [1, 1, 0, 0, 0]), e).toContain(e);
    // The settled first fold is never fewer lines than the fold in flight: no line is lost at progress 1.
    const mid = edgeNames(b, [0.9, 0, 0, 0, 0]);
    const done = edgeNames(b, [1, 0, 0, 0, 0]);
    for (const e of mid) expect(done, e).toContain(e);
  });

  it('keeps unused cuts hidden until their own hinge starts', () => {
    const b = crane();
    const folded = edgeNames(b, [1, 0, 0, 0, 0]);
    // The kite, reverse folds and wings are cut in the sheet but not folded yet.
    for (const e of ['K2-N1', 'H2-K2', 'A-H2', 'N1-N3', 'N1-X1', 'K4-N3', 'B-N1', 'B-N3']) expect(folded, e).not.toContain(e);
    expect(edgeNames(b, [1, 1, 0, 0, 0])).not.toContain('N1-N3');
    expect(edgeNames(b, [1, 1, 0, 0, 0])).not.toContain('N1-X1');
  });

  it('keeps the first fold face-on: a tilt would pull layers apart and show the page through the gaps', () => {
    const b = crane();
    for (const t of [0, 0.3, 0.7, 1]) {
      const view = viewAt(b, [t, 0, 0, 0, 0]);
      expect(view.rx, `rx at ${t}`).toBe(0);
      expect(view.ry, `ry at ${t}`).toBe(0);
    }
    // The layers still stack by depth, so they draw in order.
    const pieces = renderSculpt(b, [1, 0, 0, 0, 0]);
    expect(new Set(pieces.map((p) => Math.round(p.z * 100))).size).toBeGreaterThan(1);
  });

  it('throws shadows only from panels that stand clear of the one they fall on, and never when flat', () => {
    const b = crane();
    const thrown = (progress: number[]) => renderSculpt(b, progress).flatMap((p) => (p.shade.lit > 0 ? p.shade.wide : []));
    expect(thrown([0, 0, 0, 0, 0])).toEqual([]);
    const folded = thrown([1, 1, 1, 1, 1]);
    expect(folded.length).toBeGreaterThan(0);
    expect(folded.flat(2).every(Number.isFinite)).toBe(true);
    expect(folded.every((polygon) => polygon.length >= 3)).toBe(true);
  });

  it('keeps a shadow on the panel it falls on, and grows it from nothing as the caster lifts', () => {
    const flat = (z: number, x0 = 6, x1 = 18): Sheetlet => {
      const pts: [number, number, number][] = [[x0, 6, z], [x1, 6, z], [x1, 18, z], [x0, 18, z]];
      const k = 40 / (40 - z);
      return { pts, n: [0, 0, 1], c: [(x0 + x1) / 2, 12, z], screen: pts.map(([x, y]) => [12 + (x - 12) * k, 12 + (y - 12) * k] as const) };
    };
    // A small sheet over a larger one: the shadow is the lower sheet's, and the upper one has none.
    const [under, over] = shadesOf([flat(0, 2, 22), flat(1)]);
    expect(under!.wide).toHaveLength(1);
    expect(over!.wide).toEqual([]);
    // Lying in the same plane, nothing is thrown at all.
    expect(shadesOf([flat(0, 2, 22), flat(0)])[0]!.wide).toEqual([]);
    // The higher the caster, the further its shadow reaches past its own outline; a hair up, it barely leaves it.
    const spread = (z: number) => {
      const loop = shadesOf([flat(0, 2, 22), flat(z)])[0]!.wide[0]!;
      const own = flat(z).screen;
      return Math.max(...loop.map((p, k) => Math.hypot(p[0] - own[k]![0], p[1] - own[k]![1])));
    };
    expect(spread(0.001)).toBeLessThan(0.05);
    expect(spread(0.5)).toBeGreaterThan(spread(0.1));
    expect(spread(0.1)).toBeGreaterThan(spread(0.001));
    // Painted first, the upper sheet is drawn under the lower one and throws nothing onto it.
    expect(shadesOf([flat(0, 2, 22), flat(1)], [1, 0])[0]!.wide).toEqual([]);
    expect(shadesOf([flat(0, 2, 22), flat(1)], [0, 1])[0]!.wide).toHaveLength(1);
    // The hat brim can throw its shadow across the gap to its neighbour in either paint order.
    const neighbours = [flat(0, 12.25, 18), flat(1, 6, 12)];
    const shadow = shadesOf(neighbours, [0, 1])[0]!.wide;
    expect(shadow).toHaveLength(1);
    expect(shadesOf(neighbours, [1, 0])[0]!.wide).toEqual(shadow);
  });

  it('holds a shadow off a panel it only touches, by as much as its blur would carry it over the edge', () => {
    // Two halves of a sheet creased across the middle, the lower one bent up by `deg`, its shadow falling away downwards.
    const halves = (deg: number): Sheetlet[] => {
      const [c, k] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      const make = (pts: [number, number, number][], n: [number, number, number]): Sheetlet => ({
        pts, n, c: [0, 1, 2].map((i) => pts.reduce((sum, p) => sum + p[i]!, 0) / 4) as [number, number, number],
        screen: pts.map(([x, y, z]) => [12 + ((x - 12) * 70) / (70 - z), 12 + ((y - 12) * 70) / (70 - z)] as const),
      });
      return [
        make([[4, 4, 0], [20, 4, 0], [20, 12, 0], [4, 12, 0]], [0, 0, 1]),
        make([[4, 12, 0], [20, 12, 0], [20, 12 + 8 * c, 8 * k], [4, 12 + 8 * c, 8 * k]], [0, -k, c]),
      ];
    };
    const top = (deg: number) => Math.min(...shadesOf(halves(deg), [0, 1])[0]!.wide.flat().map(([, y]) => y));
    expect(top(1)).toBeGreaterThan(12.8);
    // Folded right over it, the flap throws its whole shadow there.
    expect(top(150)).toBeLessThan(8);
  });

  it('moves smoothly: no panel corner jumps between small steps of progress', () => {
    const b = crane();
    let worst = 0;
    for (let stop = 0; stop < 5; stop++) {
      const at = (t: number) => renderSculpt(b, b.ops.map((_, i) => (i < stop ? 1 : i === stop ? t : 0)));
      // Panels draw in a depth order that can change, so follow each by its panel number.
      const byFacet = (ps: ReturnType<typeof at>) => new Map(ps.map((p) => [p.panel, p.points]));
      let prev = byFacet(at(0));
      for (let t = 0.01; t <= 1.0001; t += 0.01) {
        const next = byFacet(at(Math.min(t, 1)));
        for (const [key, a] of prev) {
          const c = next.get(key);
          if (!c || a.length !== c.length) continue;
          for (let j = 0; j < a.length; j++) worst = Math.max(worst, Math.hypot(a[j]![0] - c[j]![0], a[j]![1] - c[j]![1]));
        }
        prev = next;
      }
    }
    // A hundredth of a step moves a corner by a small part of the 17-unit square, even at the fastest point of a fold.
    expect(worst).toBeLessThan(1.2);
  });

  it('keeps the crane: five stops, ten ops, one layer order and the same final pose', () => {
    const b = crane();
    expect(b.ops.map((o) => o.length)).toEqual([1, 4, 2, 1, 2]);
    expect(b.lift).toHaveLength(6);
    expect(b.views).toHaveLength(6);
    const done = b.ops.map(() => 1);
    expect(positions(b, done).every((p) => p.every(Number.isFinite))).toBe(true);
    // Playback ends exactly where the authored steps end: each op fully turned, each layer in its place.
    expect(fractions(b, done).flat().every((f) => f === 1)).toBe(true);
    expect(fractions(b, b.ops.map(() => 0)).flat().every((f) => f === 0)).toBe(true);
  });

  it('folds one crease after another, and layers of one crease together', () => {
    const b = crane();
    // The kite step: neck then tail, each front and back layer together.
    expect(b.beats[1]!.map((x) => x.ops)).toEqual([[0, 2], [1, 3]]);
    // The neck and tail reverse folds are two creases, folded in turn.
    expect(b.beats[2]!.map((x) => x.ops)).toEqual([[0], [1]]);
    // The wings are pulled down together.
    expect(b.beats[4]!.map((x) => x.ops)).toEqual([[0, 1]]);
    const at = (t: number) => fractions(b, [1, t, 0, 0, 0])[1]!;
    const early = at(0.25);
    expect(early[0]).toBeGreaterThan(0.1);
    expect(early[0]).toBe(early[2]);
    expect(early[1]).toBe(0);
    expect(early[3]).toBe(0);
    const late = at(0.9);
    expect(late[0]).toBe(1);
    expect(late[1]).toBeGreaterThan(0.5);
    expect(at(1)).toEqual([1, 1, 1, 1]);
  });

  it('settles a hinge that ends open like paper: it swings a little past its end, comes back and lands exactly', () => {
    const b = crane();
    for (const k of [4]) {
      const f = (t: number) => fractions(b, b.ops.map((_, i) => (i === k ? t : i < k ? 1 : 0)))[k]![0]!;
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      const curve = Array.from({ length: 101 }, (_, i) => f(i / 100));
      const peak = Math.max(...curve);
      // A visible bounce, but never a big one, and it has died away just before the end.
      expect(peak).toBeGreaterThan(1.005);
      expect(peak).toBeLessThan(1.1);
      expect(Math.abs(f(0.97) - 1)).toBeLessThan(0.02);
      // It runs forward until it reaches its end.
      const top = curve.indexOf(peak);
      for (let i = 1; i <= top; i++) expect(curve[i]!).toBeGreaterThanOrEqual(curve[i - 1]! - 1e-9);
    }
  });

  it('folds a flap flat crisply: it gathers speed, stops dead on the paper and is pressed there', () => {
    const b = crane();
    const half = b.ops.flatMap((ops, k) => ops.flatMap((op, j) => (Math.abs(Math.abs(op.angle) - 180) < 0.5 ? [[k, j] as const] : [])));
    expect(half.length).toBeGreaterThan(0);
    for (const [k, j] of half) {
      const beat = b.beats[k]!.find((x) => x.ops.includes(j))!;
      const f = (t: number) => fractions(b, b.ops.map((_, n) => (n === k ? beat.from + (beat.to - beat.from) * t : n < k ? 1 : 0)))[k]![j]!;
      const curve = Array.from({ length: 101 }, (_, i) => f(i / 100));
      for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeGreaterThanOrEqual(curve[i - 1]! - 1e-9);
      // Down by PRESS and still from there on; just before it, moving faster than its own average.
      expect(f(PRESS + 0.001)).toBeCloseTo(1, 6);
      expect(f(PRESS - 0.05)).toBeLessThan(0.97);
      expect((f(PRESS - 0.02) - f(PRESS - 0.12)) / 0.1).toBeGreaterThan(1 / PRESS);
    }
  });

  it('beats the wings of a flying model as a share of its last fold, and leaves every other fold alone', () => {
    const b = crane();
    const done = b.ops.map(() => 1);
    const shape = (flap: number) => JSON.stringify(renderSculpt(b, done, true, 0, flap));
    expect(shape(0)).toBe(JSON.stringify(renderSculpt(b, done)));
    expect(shape(0.2)).not.toBe(shape(0));
    // Nothing to beat until the wings are down.
    const before = done.map((_, i) => (i < done.length - 1 ? 1 : 0));
    expect(JSON.stringify(renderSculpt(b, before, true, 0, 0.2))).toBe(JSON.stringify(renderSculpt(b, before)));
  });

  it('closes every hinge: panels lifted apart are joined by a strip, so the page cannot show between them', () => {
    const b = crane();
    let bridged = 0;
    for (let k = 0; k < 5; k++) {
      for (let t = 0.02; t <= 1; t += 0.02) {
        const progress = b.ops.map((_, i) => (i === k ? t : i < k ? 1 : 0));
        const pieces = renderSculpt(b, progress);
        const byPanel = new Map(pieces.map((p) => [p.panel, p]));
        for (const [i, loop] of b.panels.entries()) {
          for (const [e, edge] of b.edges[i]!.entries()) {
            if (edge.other < i) continue;
            const [u, v] = [loop[e]!, loop[(e + 1) % loop.length]!];
            const [a, c] = [byPanel.get(i)!, byPanel.get(edge.other)!];
            const mine = [a.points[e]!, a.points[(e + 1) % loop.length]!];
            const other = b.panels[edge.other]!;
            const theirs = [c.points[other.indexOf(u)]!, c.points[other.indexOf(v)]!];
            const apart = mine.some((p, n) => Math.hypot(p[0] - theirs[n]![0], p[1] - theirs[n]![1]) > 0.004);
            if (!apart) continue;
            // Some panel carries a strip whose corners are exactly the four ends of the split edge.
            const strip = pieces.flatMap((p) => p.bridges).find((q) => mine.every((p) => q.some((r) => r[0] === p[0] && r[1] === p[1])) && theirs.every((p) => q.some((r) => r[0] === p[0] && r[1] === p[1])));
            expect(strip, `step ${k} at ${t.toFixed(2)}, edge ${i}-${edge.other}`).toBeDefined();
            bridged++;
          }
        }
      }
    }
    expect(bridged).toBeGreaterThan(0);
  });

  it('lays each strip down with its panel and wound the way its panel is, so the fill rule cannot cut a hole', () => {
    const b = crane();
    const area = (pts: readonly (readonly number[])[]) => pts.reduce((sum, p, i) => sum + (p[0]! * pts[(i + 1) % pts.length]![1]! - pts[(i + 1) % pts.length]![0]! * p[1]!), 0);
    for (let t = 0.05; t < 1; t += 0.05) {
      for (const piece of renderSculpt(b, [1, 1, t, 0, 0])) {
        for (const strip of piece.bridges) expect(Math.sign(area(strip))).toBe(Math.sign(area(piece.points)));
      }
    }
  });

  it('lets a popping step overshoot a little at its end, and only there', () => {
    const b = crane();
    expect(b.pop[4]).toBe(true);
    const f = (t: number) => fractions(b, [1, 1, 1, 1, t])[4]![0]!;
    expect(Math.max(...Array.from({ length: 100 }, (_, i) => f(i / 100)))).toBeGreaterThan(1);
    expect(f(0.5)).toBeLessThan(1.1);
    expect(f(1)).toBe(1);
  });

  it('moves the layers with the fold instead of snapping them halfway', () => {
    const b = crane();
    const draw = (t: number) => renderSculpt(b, [1, t, 0, 0, 0]);
    let biggest = 0;
    let prev = draw(0);
    for (let i = 1; i <= 200; i++) {
      const now = draw(i / 200);
      for (const piece of now) {
        const before = prev.find((p) => p.panel === piece.panel)!;
        piece.points.forEach((pt, k) => (biggest = Math.max(biggest, Math.hypot(pt[0] - before.points[k]![0], pt[1] - before.points[k]![1]))));
      }
      prev = now;
    }
    // No frame moves a corner far: nothing jumps at the old halfway snap.
    expect(biggest).toBeLessThan(0.9);
  });

  it('hides the cuts that no fold has used yet, and shows each crease as its fold starts', () => {
    const b = crane();
    const flat = edgeNames(b, [0, 0, 0, 0, 0]);
    // A flat sheet shows only its own edge.
    expect(flat.has('A-Hs1')).toBe(true);
    expect(flat.has('H2-K2')).toBe(false);
    expect(flat.has('K2-X1')).toBe(false);
    // The first fold shows its crease, along the diagonal, and nothing of the kite folds to come.
    const first = edgeNames(b, [0.3, 0, 0, 0, 0]);
    expect(first.has('A-H1')).toBe(true);
    expect(first.has('H2-K2')).toBe(false);
    expect(first.has('K2-N1')).toBe(false);
    // Folded flat, the later creases are still not in the paper.
    const folded = edgeNames(b, [1, 0, 0, 0, 0]);
    expect(folded.has('H2-K2')).toBe(false);
    expect(folded.has('K2-X1')).toBe(false);
    // The kite fold shows its own crease when it starts, but the neck's reverse fold is still to come.
    const kite = edgeNames(b, [1, 0.2, 0, 0, 0]);
    expect(kite.has('H2-K2')).toBe(true);
    expect(kite.has('K2-X1')).toBe(false);
    // The tail's crease waits for its turn.
    expect(edgeNames(b, [1, 0.2, 0, 0, 0]).has('C-K4')).toBe(false);
    expect(edgeNames(b, [1, 0.9, 0, 0, 0]).has('K4-N3')).toBe(true);
    // Once creased, an edge stays: the neck's crease is there for the rest of the fold.
    expect(edgeNames(b, [1, 1, 0.3, 0, 0]).has('K2-X1')).toBe(true);
    expect(edgeNames(b, [1, 1, 1, 1, 1]).has('K2-X1')).toBe(true);
  });

  it('draws a mid-step sculpture as a mid-step sculpture, not the nearest rounded one', () => {
    const f = build('crane');
    const at = (t: number) => render(f, [1, t, 0, 0, 0], 1).map((p) => p.points.flat().join(','));
    expect(at(0.3).join('|')).not.toBe(at(0.5).join('|'));
    expect(at(0.5).join('|')).not.toBe(at(0.7).join('|'));
  });

  it('plays a step of several hinges for longer than a lone fold', () => {
    const b = crane();
    expect(b.span[0]).toBe(1);
    expect(b.span[1]).toBeGreaterThan(1.2);
    const p = new FoldPlayer('flat');
    p.set('crane');
    const seen: number[] = [];
    let t = 0;
    p.onSettle = () => seen.push(t);
    while (!p.resting && t < 20) {
      p.step(1 / 60);
      t += 1 / 60;
    }
    const pace = POSES.crane.pace ?? 0.32;
    expect(seen).toHaveLength(5);
    // Step 2 (kite) takes longer than step 1 (one hinge), by the same stretch the sculpture asks for.
    const first = seen[0]!;
    const second = seen[1]! - seen[0]!;
    expect(first).toBeCloseTo(pace, 1);
    expect(second).toBeGreaterThan(pace * 1.2);
  });
});

describe('step easing', () => {
  const crane = POSES.crane.sculpt!;
  const withStep = (patch: object): SculptDef => ({ ...crane, steps: crane.steps.map((st, i) => (i === 1 ? { ...st, ...patch } : st)) });

  it('every curve starts at 0 and ends at exactly 1', () => {
    for (const e of [undefined, 'crease', 'settle', 'linear', 'in', 'out', 'inOut', 'pop', [0.3, 1.4, 0.6, 1]] as const) {
      const c = stepCurve(e, false);
      expect(c(0), String(e)).toBe(0);
      expect(c(1), String(e)).toBe(1);
    }
  });

  it('follows its definition: linear is time, a bezier is the bezier, settle is the spring, unset is a crease', () => {
    expect(stepCurve('linear', false)(0.37)).toBeCloseTo(0.37, 12);
    expect(stepCurve([0.3, 1.2, 0.5, 1], false)(0.4)).toBeCloseTo(bezierEase([0.3, 1.2, 0.5, 1], 0.4), 12);
    expect(stepCurve('out', false)(0.4)).toBeCloseTo(bezierEase(EASE_CURVES.out, 0.4), 12);
    expect(stepCurve(undefined, false)(0.4, true)).toBeCloseTo(crease(0.4), 12); // laid flat: pressed
    expect(stepCurve(undefined, false)(0.4, false)).toBeCloseTo(settle(0.4), 12); // left standing: it settles
    expect(stepCurve('settle', false, 0.2)(0.4)).toBeCloseTo(settle(0.4, 0.2), 12);
    expect(stepCurve(undefined, false, 0.2)(0.4)).toBeCloseTo(settle(0.4, 0.2), 12); // a bounce asks for the spring
    expect(stepCurve(undefined, true)(0.4)).toBeCloseTo(bezierEase(EASE_CURVES.pop, 0.4), 12);
    expect(stepCurve('linear', true)(0.4)).toBeCloseTo(0.4, 12); // ease wins over pop
  });

  it('plays a step on the curve it names, and leaves the others alone', () => {
    const a = buildSculpt(crane);
    const b = buildSculpt(withStep({ ease: 'linear' }));
    const half = (built: typeof a) => fractions(built, [1, 0.5, 0, 0, 0]);
    expect(half(b)[1]![0]!).not.toBeCloseTo(half(a)[1]![0]!, 3);
    expect(half(b)[0]).toEqual(half(a)[0]);
    // The shipped crane is unchanged: no step sets a curve.
    expect(a.curves.length).toBe(crane.steps.length);
  });

  it('rejects curves it cannot play', () => {
    expect(() => checkSculpt(withStep({ ease: 'wobble' }))).toThrow('ease must be');
    expect(() => checkSculpt(withStep({ ease: [2, 0, 0.5, 1] }))).toThrow('ease must be');
    expect(() => checkSculpt(withStep({ ease: [0.2, 0, 0.5] }))).toThrow('ease must be');
    expect(() => checkSculpt(withStep({ time: 0 }))).toThrow('time must be');
    expect(() => checkSculpt(withStep({ bounce: 1.5 }))).toThrow('bounce must be');
    expect(() => checkEase([0.2, Number.NaN, 0.5, 1])).toThrow();
  });
});

describe('play timeline', () => {
  it('lays groups end to end with a rest between, and reads time back as fold progress', () => {
    const t = timelineOf([1, 1.5, 1]);
    expect(t.starts).toEqual([0, PER_FOLD + HOLD_FOLD, PER_FOLD + HOLD_FOLD + PER_FOLD * 1.5 + HOLD_FOLD]);
    expect(t.total).toBeCloseTo(t.starts[2]! + PER_FOLD, 12);
    expect(timeAt(t, 0)).toBe(0);
    expect(timeAt(t, 1)).toBeCloseTo(t.total, 12);
    for (const f of [0, 0.1, 0.5, 0.9, 1]) expect(foldAtTime(t, timeAt(t, f))).toBeCloseTo(f, 9);
    // Resting between two groups holds the earlier one's end.
    expect(foldAtTime(t, PER_FOLD + HOLD_FOLD / 2)).toBeCloseTo(1 / 3, 12);
    expect(timelineOf([])).toEqual({ starts: [], lens: [], total: 0 });
  });
});

describe('paper colour', () => {
  const inside = (pt: readonly number[], poly: readonly (readonly number[])[]) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = [poly[i]!, poly[j]!];
      if (a[1]! > pt[1]! !== b[1]! > pt[1]! && pt[0]! < ((b[0]! - a[0]!) * (pt[1]! - a[1]!)) / (b[1]! - a[1]!) + a[0]!) c = !c;
    }
    return c;
  };
  /** Visible area of each colour: the last panel painted over a point decides what shows there. */
  const seen = (pieces: ReturnType<typeof renderSculpt>) => {
    let front = 0;
    let back = 0;
    for (let x = 0; x < 48; x++) {
      for (let y = 0; y < 48; y++) {
        const pt = [x / 2, y / 2];
        const top = pieces.findLast((p) => inside(pt, p.points) || p.bridges.some((s) => inside(pt, s)));
        if (top) top.front ? front++ : back++;
      }
    }
    return { front, back };
  };

  it('shows only the front of the crane through the whole first fold, on the default curves', () => {
    const b = buildSculpt(POSES.crane.sculpt!);
    for (let i = 0; i <= 100; i++) {
      const { front, back } = seen(renderSculpt(b, [i / 100, 0, 0, 0, 0]));
      expect(back / (front + back), `t=${i / 100}`).toBeLessThan(0.02);
    }
  });

  it('never swings a flap laid flat past its end, so it cannot pass through the layers under it', () => {
    for (const name of SCULPTURES) {
      const b = buildSculpt(POSES[name].sculpt!);
      for (const [k, ops] of b.ops.entries()) {
        const flat = ops.flatMap((o, j) => (!o.to && Math.abs(o.angle) >= 150 ? [j] : []));
        for (let i = 0; i <= 200; i++) {
          const p = Array.from({ length: b.ops.length }, (_, s) => (s < k ? 1 : s === k ? i / 200 : 0));
          for (const j of flat) expect(fractions(b, p)[k]![j]!, `${name} step ${k} op ${j}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('the fan', () => {
  it('is pleated one blade at a time, and the paper is a blade narrower after every pleat', () => {
    const b = buildSculpt(POSES.fan.sculpt!);
    const pleats = POSES.fan.sculpt!.steps.flatMap((st, k) => (st.note.startsWith('Pleat') ? [k] : []));
    expect(pleats.length).toBeGreaterThanOrEqual(6);
    const width = (k: number) => {
      const xs = positions(b, b.ops.map((_, i) => (i <= k ? 1 : 0))).map((p) => p[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    const blade = width(pleats[0]! - 1) / (pleats.length + 1);
    for (const k of pleats) expect(width(k - 1) - width(k), POSES.fan.sculpt!.steps[k]!.note).toBeCloseTo(blade, 1);
    expect(width(pleats.at(-1)!)).toBeCloseTo(blade, 1);
    // Opened, it is far wider than the stack it came from.
    expect(width(b.ops.length - 1)).toBeGreaterThan(blade * 5);
  });
});

describe('panels that overlap on screen', () => {
  it('are told apart by their edges, not by two corners in one place', () => {
    const wedge = [[0, 0], [4, 0], [2, 4], [2, 4]] as const; // a blade pinched to a point
    const over = [[1, 1], [3, 1], [3, 3], [1, 3]] as const;
    expect(overlap(wedge, over)).toBeGreaterThan(0.5);
    expect(overlap(wedge, over.map(([x, y]) => [x + 10, y] as const))).toBe(0);
  });
});
