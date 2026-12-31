import { describe, expect, it } from 'vitest';
import { BuddyMotion, describe as describeFrame } from '../src/ui/buddy/character';
import { POSE_NAMES, POSES } from '../src/lab/models';
import { build, foldGroups, FoldPlayer, poseDef, render, SHEET, split, type PoseDef, type PoseName, type V2 } from '../src/ui/buddy/origami';
import { overlap, paintOrder } from '../src/ui/buddy/layers';
import type { V3 } from '../src/ui/buddy/mat';
import { faceShown } from './helpers/buddy-play';

const area = (poly: readonly V2[]) => Math.abs(poly.reduce((a, [x, y], i) => {
  const [nx, ny] = poly[(i + 1) % poly.length]!;
  return a + x * ny - nx * y;
}, 0)) / 2;

/** How many folds a model takes: its creases, or the stages of a sculpture. */
const folds = (name: PoseName) => {
  const def: PoseDef = poseDef(name);
  return def.sculpt ? def.sculpt.steps.length : def.creases.length;
};

/** The most any fold may turn in one 60fps frame, in degrees. A crease is quickest just before it lands, and the plane opens all six of its folds in half a second. */
const MAX_STEP = 64;

/** Play a player at 60fps until it rests, recording the largest change in any fold angle between frames. */
function play(p: FoldPlayer, limit = 40) {
  let jump = 0;
  let prev = { name: p.current, angles: p.angles() };
  let t = 0;
  while (!p.resting && t < limit) {
    p.step(1 / 60);
    t += 1 / 60;
    const now = { name: p.current, angles: p.angles() };
    if (now.name === prev.name) now.angles.forEach((a, i) => (jump = Math.max(jump, Math.abs(a - prev.angles[i]!))));
    // The pose only swaps once the sheet is flat, so either side of a swap every fold is near 0.
    else for (const a of [...prev.angles, ...now.angles]) jump = Math.max(jump, Math.abs(a));
    prev = now;
  }
  return { jump, t };
}

describe('poses', () => {
  it('rest flat as a plain square', () => {
    const f = build('flat');
    expect(f.facets).toHaveLength(1);
    expect(f.steps).toHaveLength(0);
    const [piece] = render(f, [], 0);
    const xs = piece!.points.map(([x]) => x);
    const ys = piece!.points.map(([, y]) => y);
    expect(Math.min(...xs)).toBeCloseTo(SHEET.x, 6);
    expect(Math.max(...xs)).toBeCloseTo(SHEET.x + SHEET.size, 6);
    expect(Math.min(...ys)).toBeCloseTo(SHEET.y, 6);
    expect(Math.max(...ys)).toBeCloseTo(SHEET.y + SHEET.size, 6);
    expect(piece!.front).toBe(true);
    expect(piece!.light).toBeCloseTo(0, 6);
  });

  it('cut the whole sheet into nonempty facets', () => {
    for (const name of POSE_NAMES) {
      const f = build(name);
      expect(f.facets.length, name).toBeGreaterThan(0);
      const total = f.facets.reduce((a, facet) => a + area(facet.poly), 0);
      expect(total, name).toBeCloseTo(SHEET.size ** 2, 6);
      // A crease that bends the paper is played as several soft ones.
      expect(f.steps.filter((st) => !st.soft).length, name).toBeLessThanOrEqual(folds(name));
      expect(f.steps.length, name).toBeGreaterThanOrEqual(folds(name));
      for (const st of f.steps) expect(st.ref).toBeLessThan(f.facets.length);
    }
  });

  it('crease the square from edge to edge, and stay inside it after that', () => {
    const onEdge = ([u, v]: readonly [number, number]) => u === 0 || u === 1 || v === 0 || v === 1;
    for (const name of POSE_NAMES) {
      for (const [k, c] of (POSES[name] as PoseDef).creases.entries()) {
        for (const end of [c.from, c.to]) {
          expect(end.every((x) => x >= 0 && x <= 1), `${name} crease end inside the sheet`).toBe(true);
          // A later fold is made where the folded paper lies, and that may be well inside the square it came from.
          if (k === 0) expect(onEdge(end), `${name} crease end on the edge`).toBe(true);
        }
        expect(Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1])).toBeGreaterThan(0.2);
      }
    }
  });

  it('fold through angles paper can take', () => {
    for (const name of POSE_NAMES) {
      const f = build(name);
      // A rolled fold is a run of soft steps, none of them the fold itself.
      const hard = (POSES[name] as PoseDef).creases.some((c) => c.roll) ? null : f.steps;
      for (const [k, c] of POSES[name].creases.entries()) {
        expect(Math.abs(c.angle), name).toBeGreaterThan(0);
        expect(Math.abs(c.angle), name).toBeLessThanOrEqual(180);
        // Only a fold laid fully flat counts as flat, and a flat fold never overshoots past 180.
        if (hard) expect(hard[k]!.flat, `${name} fold ${k}`).toBe(Math.abs(c.angle) === 180);
      }
      const v = POSES[name].view;
      for (const deg of [v.rx, v.ry, v.rz]) expect(Math.abs(deg)).toBeLessThanOrEqual(90);
      expect(v.s).toBeGreaterThan(0.8);
      // A model folded down small (the helmet) is brought closer.
      expect(v.s).toBeLessThanOrEqual(1.6);
      expect(POSES[name].pad).toBeGreaterThanOrEqual(0);
      expect(POSES[name].pad).toBeLessThanOrEqual(1);
    }
  });

  it('render finite pieces at every stage of every fold', () => {
    const p = new FoldPlayer();
    for (const name of POSE_NAMES) {
      const f = build(name);
      for (const t of [0, 0.15, 0.3, 0.5, 0.65, 0.8, 0.9, 1]) {
        // The folds are made in turn, as they are played: all of them half made at once is a shape no paper takes.
        p.scrub(name, t);
        const pieces = render(f, p.angles(), p.amount());
        expect(pieces).toHaveLength(f.facets.length);
        for (const p of pieces) {
          for (const x of [...p.points.flat(), ...p.m, p.light, p.z]) expect(Number.isFinite(x), `${name} at ${t}`).toBe(true);
          expect(p.light).toBeGreaterThanOrEqual(-1);
          expect(p.light).toBeLessThanOrEqual(1);
        }
        // Drawn inside a generous margin around the 24-unit box.
        for (const p of pieces) for (const [x, y] of p.points) expect(Math.abs(x - 12) < 16 && Math.abs(y - 12) < 16, name).toBe(true);
      }
    }
  });

  it('keep the printed face on some facet that faces you, except a sculpture (which has none)', () => {
    for (const name of POSE_NAMES) {
      const f = build(name);
      const pieces = render(f, f.steps.map((s) => s.angle), 1);
      const shows = pieces.some((p) => p.front && f.facets[p.facet]!.face);
      if ('faceless' in POSES[name] && POSES[name].faceless) continue;
      expect(shows, name).toBe(true);
    }
  });

  it('draw no face on a folded sculpture, and the face on every fold that keeps one', () => {
    // What is drawn, not what the model's definition says: a held model, fully folded, as the buddy paints it.
    const faced: string[] = [];
    for (const name of POSE_NAMES) {
      const m = new BuddyMotion({ mood: 'clear', reduced: true });
      m.hold(name);
      const shown = faceShown(describeFrame(m.step(0)));
      expect([0, 1], name).toContain(shown);
      if (shown) faced.push(name);
    }
    // The note and its everyday folds are the ones with a face; nothing the product celebrates with has one.
    expect(new Set(faced)).toEqual(new Set(['flat', 'dogear', 'grip', 'peek', 'tucked', 'droop']));
  });
});

describe('split', () => {
  it('cuts a square along a line into two pieces that add back up', () => {
    const sq: V2[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const [a, b] = split(sq, [0.5, 0], [0.5, 1]);
    expect(area(a)).toBeCloseTo(0.5, 9);
    expect(area(b)).toBeCloseTo(0.5, 9);
  });
});

describe('fold player', () => {
  it('goes from any pose to any other and comes to rest there, smoothly', () => {
    for (const from of POSE_NAMES) {
      for (const to of POSE_NAMES) {
        const p = new FoldPlayer(from);
        p.set(to);
        const { jump } = play(p);
        expect(p.current, `${from} -> ${to}`).toBe(to);
        expect(p.resting, `${from} -> ${to}`).toBe(true);
        p.angles().forEach((a, i) => expect(a).toBeCloseTo(build(to).steps[i]!.angle, 6));
        // No fold leaps more than a few degrees in one frame at 60fps.
        expect(jump, `${from} -> ${to}`).toBeLessThan(MAX_STEP);
      }
    }
  });

  it('is reversible: there and back again ends where it began', () => {
    for (const a of POSE_NAMES) {
      const b: PoseName = a === 'boat' ? 'plane' : 'boat';
      const p = new FoldPlayer(a);
      const start = p.angles();
      p.set(b);
      play(p);
      p.set(a);
      play(p);
      expect(p.current).toBe(a);
      expect(p.angles()).toEqual(start);
    }
  });

  it('changes its mind mid-fold without a jump', () => {
    const p = new FoldPlayer('flat');
    p.set('plane');
    for (let i = 0; i < 40; i++) p.step(1 / 60);
    expect(p.current).toBe('plane');
    expect(p.resting).toBe(false);
    p.set('dogear');
    const { jump } = play(p);
    expect(p.current).toBe('dogear');
    expect(p.resting).toBe(true);
    expect(jump).toBeLessThan(MAX_STEP);
  });

  it('snaps straight to a pose, and starts part-folded on request', () => {
    const p = new FoldPlayer('flat');
    p.snap('boat');
    expect(p.resting).toBe(true);
    expect(p.amount()).toBe(1);
    p.from('tucked', 0.5);
    p.set('flat');
    expect(p.resting).toBe(false);
    play(p);
    expect(p.current).toBe('flat');
  });

  it('reports each fold as it lands', () => {
    const p = new FoldPlayer('flat');
    const landed: number[] = [];
    p.onSettle = (dir) => landed.push(dir);
    p.set('dogear');
    play(p);
    p.set('flat');
    play(p);
    expect(landed).toEqual([1, -1]);
  });

  it('survives a long frame', () => {
    const p = new FoldPlayer('boat');
    p.set('fan');
    p.step(5);
    for (const a of p.angles()) expect(Number.isFinite(a)).toBe(true);
  });
});

describe('a model with no face, folded along straight creases', () => {
  const straight = POSE_NAMES.filter((n) => POSES[n].faceless && !POSES[n].sculpt);
  it('stays in the middle as it gets smaller, and is turned on the table by its first fold only', () => {
    expect(straight.length).toBeGreaterThan(3);
    for (const name of straight) {
      const v = POSES[name].view;
      const p = new FoldPlayer(name);
      for (let i = 0; i <= 40; i++) {
        p.scrub(name, i / 40);
        const at = render(build(name), p.angles(), p.amount()).flatMap((piece) => piece.points);
        const mid = (k: 0 | 1) => (Math.min(...at.map((q) => q[k])) + Math.max(...at.map((q) => q[k]))) / 2;
        // Perspective may pull the middle of a tilted shape a little to one side.
        expect(Math.abs(mid(0) - 12), `${name} across at ${i / 40}`).toBeLessThan(Math.abs(v.x) + 1);
        expect(Math.abs(mid(1) - 12), `${name} down at ${i / 40}`).toBeLessThan(Math.abs(v.y) + 1);
      }
    }
  });
});

describe('crane last fold', () => {
  it('never draws a back layer over the layer in front of it, then back again', () => {
    // As the wings come down, panels that overlap pass each other in depth once. A layer painted under the one behind
    // it for a few frames shows as a pair swapping paint order and then swapping back, again and again: no pair may
    // swap more than twice (out and home).
    const f = build('crane');
    const p = new FoldPlayer();
    const N = 240;
    const from = 1 - 1 / foldGroups('crane').length;
    const swaps = new Map<string, number>();
    let before: Map<number, number> | null = null;
    for (let i = 0; i <= N; i++) {
      p.scrub('crane', from + ((1 - from) * i) / N);
      const pieces = render(f, p.angles(), p.amount());
      expect(pieces.length).toBe(f.facets.length);
      const at = new Map(pieces.map((q, k) => [q.facet, k]));
      if (before) {
        for (const a of pieces) {
          for (const b of pieces) {
            // Panels that only meet at a hinge cover nothing of each other, whichever is painted first.
            if (a.facet >= b.facet || !overlap(a.points, b.points, 0.3)) continue;
            if (at.get(a.facet)! < at.get(b.facet)! === before.get(a.facet)! < before.get(b.facet)!) continue;
            const key = `${a.facet}/${b.facet}`;
            swaps.set(key, (swaps.get(key) ?? 0) + 1);
          }
        }
      }
      before = at;
    }
    const worst = [...swaps].filter(([, n]) => n > 2);
    expect(worst).toEqual([]);
    // The wings do pass the body: the test is watching real crossings.
    expect(swaps.size).toBeGreaterThan(5);
  });

  it.each(POSE_NAMES)('%s shows the side of the paper that faces you, even a hair off edge-on', (name) => {
    const f = build(name);
    const p = new FoldPlayer();
    const wrong: string[] = [];
    for (let i = 0; i <= 400; i++) {
      p.scrub(name, i / 400);
      for (const q of render(f, p.angles(), p.amount())) {
        const sum = q.points.reduce((a, [x, y], k) => a + x * q.points[(k + 1) % q.points.length]![1] - q.points[(k + 1) % q.points.length]![0] * y, 0) / 2;
        const flat = f.facets[q.facet]!.poly;
        const way = flat.reduce((a, [x, y], k) => a + x * flat[(k + 1) % flat.length]![1] - flat[(k + 1) % flat.length]![0] * y, 0);
        // A flap of two layers shows the front on both faces.
        if (Math.abs(sum) > 0.02 && !(q.front && f.def.sculpt?.doubled?.length) && q.front !== sum * way > 0) wrong.push(`${i / 400}: panel ${q.facet} (${sum.toFixed(3)})`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('paint order', () => {
  it('puts a folded edge over the flat paper it lies against', () => {
    const sheet = (x: number, seams: number[]) => {
      const corners: V2[] = [[x, 8], [x + 4, 8], [x + 4, 16], [x, 16]];
      return { pts: corners.map(([a, b]): V3 => [a, b, 0]), n: [0, 0, 1] as V3, screen: corners, c: [x + 2, 12, 0] as V3, seams };
    };
    const folded = sheet(8, [0, 1, 0, 0]);
    const flat = sheet(12, [0, 0, 0, 0]);
    expect(paintOrder([folded, flat])).toEqual([1, 0]);
    expect(paintOrder([flat, folded])).toEqual([0, 1]);
  });
});
