/*
  Paper folds without a break. This suite plays each of the long folds (crane, helmet, plane) through 100 frames a step of
  `describe()`, with no browser, and fails when something in the drawing jumps between two frames: a panel's fill
  (a blue flap turning yellow in one tick), a shadow (switched on or off instead of fading), a crease or the edge of a
  layer beneath (a whole web of lines appearing at once, or a crease that blinks off), or the shadow on the page.
  It also fails when the edge of a layer beneath is drawn where no layer lies: a dark tick at the end of a crease.

  Each frame is reduced to what the eye follows (tests/helpers/buddy-frame.ts): the colour under every cell of a grid, how
  dark the shadows make it, and the length of line that shows (a crease folded underneath is not counted). `LIMIT` is the most each of those may
  change in one frame, set a little above the fastest honest move in these folds and far below a pop. Each crease is
  also followed on its own: it grows with its hinge and is never lost. The paper's corners are followed too, so a
  drawing that stands still for a frame and then catches up fails (`LURCH`), and so is the face: these models have
  none, so none is ever printed on them, from the first frame (the blank sheet in the note's outline) to the last.
*/
import '../src/lab/models';
import { describe as suite, expect, it } from 'vitest';
import { BuddyMotion, describe, RIDGE } from '../src/ui/buddy/character';
import { build, render, type PoseName } from '../src/ui/buddy/origami';
import { apart, colour, loops, see, SIGNALS, type Signal, type V2 } from './helpers/buddy-frame';

/** Frames in a play of a model: 100 to a step, so a model with more steps is not played faster than the rest. */
const framesOf = (name: PoseName) => Math.max(500, 100 * build(name).groups.length);

type Jump = { at: number; signal: Signal; by: number };

function play(name: PoseName) {
  const FRAMES = framesOf(name);
  const m = new BuddyMotion({ mood: 'clear', seed: 1, reduced: true });
  const frames = Array.from({ length: FRAMES + 1 }, (_, s) => {
    m.hold(name, s / FRAMES);
    const pose = m.step(0);
    // How strongly each edge of each facet is creased, for the lines inside the sheet (its own edges are always drawn).
    const seams = new Map<string, number>();
    // Where each panel's corners are drawn.
    const corners = new Map<number, V2[]>();
    if (pose.paper.name === name) {
      const folded = build(name);
      for (const piece of render(folded, pose.paper.angles, pose.paper.amount)) {
        for (const [e, strength] of (piece.seams ?? []).entries()) seams.set(`${piece.facet}/${e}`, strength);
        corners.set(piece.facet, piece.points);
      }
    }
    return { seen: see(describe(pose)), clock: [...m.fold.clock], seams, corners };
  });
  const steps = frames.slice(1).map((fr, s) => apart(frames[s]!.seen, fr.seen));
  // The furthest any corner of the paper travels in each frame.
  const travel = frames.slice(1).map((fr, s) => {
    let most = 0;
    for (const [facet, now] of fr.corners) {
      const before = frames[s]!.corners.get(facet);
      if (before?.length === now.length) for (const [k, p] of now.entries()) most = Math.max(most, Math.hypot(p[0] - before[k]![0], p[1] - before[k]![1]));
    }
    return most;
  });
  const jumps: Jump[] = [];
  for (const [s, step] of steps.entries()) for (const signal of SIGNALS) if (step[signal] > (LIMITS[name]?.[signal] ?? LIMIT[signal])) jumps.push({ at: s / FRAMES, signal, by: Math.round(step[signal] * 100) / 100 });
  // The frames where a step of the fold has just finished, and the model at rest.
  const ends = frames.filter((fr, s) => s > 0 && fr.clock.filter((c) => c >= 1).length > frames[s - 1]!.clock.filter((c) => c >= 1).length);
  // A frame in which the paper moves well over what it does in the frame on either side: the drawing held still and
  // then caught up, or leapt. Folds ease in and out, so honest motion changes pace by a few percent a frame.
  const lurches: { at: number; by: number; around: number }[] = [];
  for (let s = 1; s < travel.length - 1; s++) {
    const around = Math.max(travel[s - 1]!, travel[s + 1]!);
    if (travel[s]! > LURCH.least && travel[s]! > LURCH.times * around) lurches.push({ at: (s + 1) / FRAMES, by: Math.round(travel[s]! * 1000) / 1000, around: Math.round(around * 1000) / 1000 });
  }
  return { frames, steps, travel, jumps, lurches, ends };
}

/**
 * The most each signal may change from one frame to the next. The fastest honest moves in these folds: 4.8 of fill
 * (the crane's first fold), 1.5 of shadow, 15 of crease (the crane; 12 on the helmet and the plane), 34 of ridge (the plane), 0.01
 * of ground shadow. The pops this suite was written against were several times these: a whole crease web is over a
 * hundred units of line, a flap flipping colour is 20 or more of fill. The smallest was 6.6 of fill: one blue corner
 * of the helmet drawn under the panel it lies on for a few frames.
 */
const LIMIT: Record<Signal, number> = { fill: 6, shadow: 3, crease: 20, line: 0.15, ridge: 36, rim: 0.15, ground: 0.03, rig: 0.5 };
/**
 * What one model may do that the others may not. Folding the whole sheet in half turns 6.8 of fill a frame at its
 * quickest (the helmet, the cat and the swan, whose first folds these are; the helmet is drawn 1.6 times life size too).
 * The helmet's brim comes down over some ten layers whose bottom edges lie on one line: it covers them in a single
 * frame, and this measure counts that one line ten times (67 units, with 1.4 of fill). The cat is turned over, and
 * the plane's second wing comes out from behind the first, the same way: their lines all lie on one as they pass edge-on.
 * The swan is turned over with all its layers on it, so its whole web of lines closes to one and opens again within
 * two frames (100 of crease). As it starts to fold in half, the ridges of its halves, which lie along its own outline,
 * are no longer drawn (68 of ridge): filmed at 300 px, the frames on either side look the same.
 */
const LIMITS: Partial<Record<PoseName, Partial<Record<Signal, number>>>> = {
  helmet: { crease: 70, fill: 7 },
  cat: { crease: 30, fill: 7, line: 0.2 },
  swan: { crease: 101, fill: 7, line: 0.2, ridge: 69 },
  plane: { crease: 40, fill: 7, line: 0.2 },
};
/**
 * A lurch: a corner of the paper travels more than `least` (of the 24-unit sheet) in a frame, and more than `times`
 * what any corner does in the frame before and the frame after. Honest motion is within 1.05 times its neighbours. The
 * plane's small pops were this: its drawing was cached by angles rounded to 1.5°, so near each end of a fold it stood
 * still for two or three frames and then moved 0.2 to 0.3 at once. `least` is under a pixel on the corner buddy: a flap
 * that lands crisply moves up to 0.15 in its last frame, having slowed as its tip turned round towards the page.
 */
const LURCH = { least: 0.15, times: 1.5 };
/** The most one crease may strengthen in a frame, and the most it may ever weaken (rounding in the engine's cache). */
const GROWTH = 0.3;
const SLACK = 0.02;
/**
 * The most ridge a frame may draw where no layer lies, in sheet units of full-strength line. The ticks this guards
 * against were 0.2 to 1.2: a quarter of a unit of line, near full strength, at each end of a first fold's crease.
 */
const STRAY = 0.02;
const MODELS: readonly PoseName[] = ['crane', 'helmet', 'plane', 'fuji', 'cat', 'swan'];
/** The folds whose first creases meet the sheet's edge, and the sculpture and the helmet that share the ridge code with them. */
const RIDGED: readonly PoseName[] = ['plane', 'fuji', 'crane', 'helmet'];
const played = new Map<PoseName, ReturnType<typeof play>>();
const run = (name: PoseName) => played.get(name) ?? played.set(name, play(name)).get(name)!;

// The first test to ask for a model plays all of it, which takes a few seconds.
suite('a fold plays without a break', { timeout: 60_000 }, () => {
  it('reads the colours, paths and shadows the engine writes', () => {
    expect(colour('color-mix(in srgb, var(--gf-buddy-paper, var(--gf-sticky)) 50%, #000)').map((v) => Math.round(v * 255))).toEqual([128, 113, 45]);
    expect(loops('M0 0L1 0L1 1ZM2 2L3 3')).toEqual([
      { closed: true, points: [[0, 0], [1, 0], [1, 1]] },
      { closed: false, points: [[2, 2], [3, 3]] },
    ]);
    const flat = see({ 's0:display': 'inline', 'p0:d': 'M0 0L12 0L12 12L0 12Z', 'p0:style': 'fill:#ffe15a;stroke:none', 'rig:transform': 'rotate(0)' });
    const flipped = see({ 's0:display': 'inline', 'p0:d': 'M0 0L12 0L12 12L0 12Z', 'p0:style': 'fill:#8cc8f2;stroke:none', 'rig:transform': 'rotate(0)' });
    // A quarter of the sheet turning from yellow to blue is far past the floor: this is the pop the suite exists for.
    expect(apart(flat, flipped).fill).toBeGreaterThan(40);
    const shaded = see({
      's0:display': 'inline', 'p0:d': 'M0 0L12 0L12 12L0 12Z', 'p0:style': 'fill:#ffe15a;stroke:none', 'rig:transform': 'rotate(0)',
      'h0:display': 'inline', 'k0:d': 'M0 0L12 0L12 12L0 12Z', 'ha0:d': 'M0 0L6 0L6 6L0 6Z', 'ha0:opacity': '0.1',
      'e0:d': 'M0 0L12 0L12 12L0 12Z', 'e0:style': 'fill:none;stroke:color-mix(in srgb, var(--gf-sticky-back) 55%, #000)',
    });
    expect(apart(flat, shaded).shadow).toBeCloseTo(3.6, 1);
    expect(apart(flat, shaded).crease).toBeCloseTo(48, 5);
  });

  for (const name of MODELS) {
    it(`${name}: no fill, shadow, crease or ground shadow jumps between two frames`, () => {
      const { jumps } = run(name);
      expect(jumps, jumps.map((j) => `${j.signal} by ${j.by} at ${j.at}`).join('\n')).toEqual([]);
    });

    it(`${name}: the paper never stands still and then catches up`, () => {
      const { lurches } = run(name);
      expect(lurches, lurches.map((l) => `moved ${l.by} at ${l.at}, ${l.around} either side`).join('\n')).toEqual([]);
    });

    it(`${name}: never prints a face, flat or folded`, () => {
      // A model with no face has none at any point of its folding. A face left where the note was showed through the
      // first flap, and one printed across a cut sheet had a hairline through each eye.
      const FRAMES = framesOf(name);
      const faced = run(name).frames.flatMap((fr, s) => (fr.seen.face || fr.seen.prints.length ? [`${fr.seen.prints.length} at ${s / FRAMES}`] : []));
      expect(faced, faced.join('\n')).toEqual([]);
    });

    it(`${name}: starts as a blank sheet in the note's outline and ends standing off the page`, () => {
      const { frames } = run(name);
      const FRAMES = framesOf(name);
      const [first, last] = [frames[0]!.seen, frames[FRAMES]!.seen];
      // Flat, it is a square of paper outlined as the note is: the rim is there in full and none of its own lines is.
      expect([first.rim, first.line, first.ridge, first.ground]).toEqual([1, 0, 0, 0]);
      expect(Math.max(...first.dark)).toBe(0);
      // Folded, its own creases have taken over from the rim, and it stands off the page.
      expect(last.rim).toBe(0);
      expect(last.line).toBeGreaterThan(0.75);
      expect(last.ground).toBeGreaterThan(0.2);
      // Pressed flat, no panel of a model is turned from the light.
      if (!['fuji', 'cat', 'swan', 'helmet'].includes(name)) expect(Math.max(...last.dark)).toBeGreaterThan(0.05);
      // The rim gives way to the model's own lines as they form, never before: the two always add up to an outline.
      for (const [s, fr] of frames.entries()) expect(fr.seen.rim + fr.seen.line, `at ${s / FRAMES}`).toBeGreaterThan(0.6);
    });

    it(`${name}: every crease grows with its own fold and is never lost`, () => {
      const { frames } = run(name);
      const FRAMES = framesOf(name);
      const most = new Map<string, number>();
      const faults: string[] = [];
      let grew = 0;
      for (const [s, fr] of frames.entries()) {
        if (!s) continue;
        for (const [edge, now] of fr.seams) {
          const before = frames[s - 1]!.seams.get(edge) ?? 0;
          if (now - before > GROWTH) faults.push(`${edge} appears at ${s / FRAMES}: ${before.toFixed(2)} to ${now.toFixed(2)}`);
          if (now < (most.get(edge) ?? 0) - SLACK) faults.push(`${edge} fades at ${s / FRAMES}: ${(most.get(edge) ?? 0).toFixed(2)} to ${now.toFixed(2)}`);
          if (now > before + 1e-6 && now < 1) grew++;
          most.set(edge, Math.max(most.get(edge) ?? 0, now));
        }
      }
      expect(faults.slice(0, 12)).toEqual([]);
      // Creases really do ramp: plenty of frames catch one part way.
      expect(grew).toBeGreaterThan(50);
      const last = frames[FRAMES]!.seams;
      expect([...last.values()].filter((v) => v >= 0.99).length).toBeGreaterThan(last.size * 0.5);
    });

    it(`${name}: a crease made by one step is still there after every later step`, () => {
      const { ends } = run(name);
      expect(ends.length).toBeGreaterThan(1);
      let before = 0;
      for (const end of ends) {
        // The first fold of a sheet leaves a crease at least the length of the sheet's edge; none is ever lost.
        expect(end.seen.crease).toBeGreaterThan(24);
        expect(end.seen.crease).toBeGreaterThan(before * 0.6);
        before = end.seen.crease;
      }
    });
  }

  for (const name of RIDGED) {
    it(`${name}: the edge of a layer beneath is drawn only where a layer lies`, () => {
      // A flap starting to fold away behind the sheet is not under the panel it hinges on. Its raw edge, drawn a step
      // inside its true place, once ran on past the hinge and left a dark tick on that panel at the end of the crease.
      const { frames } = run(name);
      const FRAMES = framesOf(name);
      const worst = frames.map((fr, s) => [fr.seen.stray, s / FRAMES] as const).sort((a, b) => b[0] - a[0])[0]!;
      expect(worst[0], `at ${worst[1]}`).toBeLessThan(STRAY);
      // Check the length of visible ridges independently of their deliberately faint ink.
      expect(Math.max(...frames.map((fr) => fr.seen.ridge / RIDGE.opacity))).toBeGreaterThan(20);
    });
  }

  it('crane: folded flat, the stack still shows the edges of its layers', () => {
    const { ends } = run('crane');
    // After the first two folds every panel lies flat on another. The layers beneath show through as ridges.
    expect(ends[0]!.seen.ridge).toBeGreaterThan(2);
    expect(ends[1]!.seen.ridge).toBeGreaterThan(4);
  });
});

if (process.env.FOLD_REPORT) {
  it('report', () => {
    for (const name of new Set([...MODELS, ...RIDGED])) {
      const { steps, ends } = run(name);
      const FRAMES = framesOf(name);
      console.log(name);
      for (const signal of SIGNALS) {
        const top = steps.map((st, s) => [st[signal], s / FRAMES] as const).sort((a, b) => b[0] - a[0]).slice(0, 10);
        const sorted = steps.map((st) => st[signal]).sort((a, b) => a - b);
        console.log(`  ${signal}: median ${sorted[sorted.length >> 1]!.toFixed(2)} p95 ${sorted[Math.floor(sorted.length * 0.95)]!.toFixed(2)} top ${top.map(([v, t]) => `${v.toFixed(2)}@${t}`).join(' ')}`);
      }
      const frames = run(name).frames;
      const stray = frames.map((fr, s) => [fr.seen.stray, s / FRAMES] as const).sort((a, b) => b[0] - a[0])[0]!;
      console.log(`  stray ridge: at most ${stray[0].toFixed(3)} at ${stray[1]}; most ridge showing ${Math.max(...frames.map((fr) => fr.seen.ridge)).toFixed(1)}`);
      let [up, down] = [0, 0];
      const most = new Map<string, number>();
      for (const [s, fr] of frames.entries()) for (const [edge, now] of fr.seams) {
        if (s) up = Math.max(up, now - (frames[s - 1]!.seams.get(edge) ?? 0));
        down = Math.max(down, (most.get(edge) ?? 0) - now);
        most.set(edge, Math.max(most.get(edge) ?? 0, now));
      }
      console.log(`  one crease: grows at most ${up.toFixed(3)} a frame, weakens at most ${down.toFixed(3)}; ${frames[FRAMES]!.seams.size} edges`);
      console.log('  ends', ends.map((e) => `${e.clock.join('/')} crease ${e.seen.crease.toFixed(1)} line ${e.seen.line.toFixed(2)} ridge ${e.seen.ridge.toFixed(1)} ground ${e.seen.ground}`).join(' | '));
    }
  });
}
