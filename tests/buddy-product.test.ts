/*
  The product's buddy, held to its contracts. tests/fold-continuity.test.ts scrubs the lab's models; this suite plays
  what the extension and the site play (a mood is set, the real fold player runs at 60 frames a second) and checks the
  frames people actually see: the hand-offs between the flat note and a fold, the pad behind it, the face, and how long
  each state is shown against how long its animation takes. See tests/helpers/buddy-play.ts for the scenarios.

  A contract the product does not meet yet is written here all the same, as an expected failure (`it.fails`) that names
  the audit package which will fix it (docs/audits/buddy-2026-11-13/report.md). That package turns it into a plain
  `it`; until then the suite fails if the contract starts to hold by accident, so the mark cannot go stale.
*/
import { describe as suite, expect, it } from 'vitest';
import { DONE_FOR } from '../src/content/mood';
import { BuddyMotion, CELEBRATION_FOR, describe, FAN_FOR, GATHER, poseFor, scene, shade, TURN_OVER } from '../src/ui/buddy/character';
import { MOODS } from '../src/ui/buddy/clips';
import { THOUGHT_DOODLES } from '../src/ui/buddy/face';
import type { PoseName } from '../src/ui/buddy/origami';
import { doubleArea } from '../src/ui/buddy/mat';
import { apart, see } from './helpers/buddy-frame';
import { DT, faceBackAfter, faceless, faceShown, folded, glintAstray, padOpacity, padShowing, panels, propsShown, SCENARIOS, scenario, shift, shotsOf, timeline, type Shot } from './helpers/buddy-play';

type Check = (shots: readonly Shot[]) => string[];
const at = (s: Shot) => `${s.t.toFixed(3)}s`;
/** The first few faults and how many there were: enough to read in a failure. */
const brief = (faults: string[]) => (faults.length > 6 ? [...faults.slice(0, 6), `and ${faults.length - 6} more`] : faults);

// --- The contracts ---------------------------------------------------------------------------------------------------

/**
 * The face is printed on the flat note and on the folds that keep one (the lifted corner, the standing card). A model
 * with no face (the crane, the fan) must have lost it before its first fold leaves the flat sheet and must not have it
 * back until its last fold has opened: a face left where the note was shows through the folding flap.
 */
const faceStaysOnTheNote: Check = (shots) =>
  shots.filter((s) => faceless(s.current) && folded(s) && faceShown(s.frame) > 0.01).map((s) => `${at(s)}: the face shows at ${faceShown(s.frame).toFixed(2)} on the folding ${s.current}`);

/**
 * What goes with the face goes with it: the z's of sleep, the magnifier and the Ideas doodles belong to a note that
 * has a face, and none of them hangs beside a crane that is folding or unfolding.
 */
const propsGoWithTheFace: Check = (shots) =>
  shots.filter((s) => faceless(s.current) && folded(s) && propsShown(s.frame) > 0.01).map((s) => `${at(s)} (${s.mood}): a prop shows at ${propsShown(s.frame).toFixed(2)} beside the folding ${s.current}`);

/**
 * The pad behind the note is paper: there or not there. It never cross-fades (a half-seen pad is a tinted ghost of a
 * square behind the fold), and it is only taken away or put back while the note covers it.
 */
const padNeverGhosts: Check = (shots) => {
  const faults: string[] = [];
  for (const [i, s] of shots.entries()) {
    const now = padOpacity(s.frame);
    if (now.some((o) => o > 0.001 && o < 0.999)) faults.push(`${at(s)}: the pad is drawn at ${now.join(' and ')} opacity`);
    if (!i) continue;
    const before = padOpacity(shots[i - 1]!.frame);
    const [was, is] = [Math.max(...before) > 0.5, Math.max(...now) > 0.5];
    if (was !== is) {
      const showing = padShowing(was ? shots[i - 1]!.frame : s.frame);
      if (showing > SWITCH) faults.push(`${at(s)}: the pad ${is ? 'appears' : 'goes'} while ${showing.toFixed(1)} units of it show`);
    }
  }
  return faults;
};
/** How much of the pad may show (of 289 units a sheet) in the frame it is switched: a sliver no wider than a line. */
const SWITCH = 0.5;

/**
 * The most the drawing may change in the one frame where the paper is recut from one model to another. Both lie flat
 * at that moment, so the recut itself should move nothing. The next fold starts in the same frame, and a fold's first
 * frame is not small (the corner lifts 0.3 units, a whole sheet turning changes tone all over, the fan is at its
 * fastest), so a change counts as a jump only when it is over the floor here and also well over what the fold goes on
 * to do in its next frame (a quarter more of outline or shadow, twice the fill). The pops
 * this guards against: a silhouette jumping 0.6 to 1.5 units as the note's soft shape was dropped or put back, with
 * nothing moving in the frames after.
 */
const SWAP = { shift: 0.15, fill: 6, shadow: 1.5, ground: 0.03 };
type Jumps = { shift: number; fill: number; shadow: number; ground: number };
const between = (a: Shot, b: Shot): Jumps => {
  const j = apart(see(a.frame), see(b.frame));
  return { shift: shift(a.frame, b.frame), fill: j.fill, shadow: j.shadow, ground: j.ground };
};
/** The swaps in a scenario, each with what changed in its frame and in the frame after. */
const swaps = (shots: readonly Shot[]) =>
  shots.flatMap((s, i) => {
    if (!i || s.current === shots[i - 1]!.current) return [];
    const next = shots[i + 1] ? between(s, shots[i + 1]!) : { shift: 0, fill: 0, shadow: 0, ground: 0 };
    return [{ s, from: shots[i - 1]!.current, now: between(shots[i - 1]!, s), next }];
  });
const jumped = (now: Jumps, next: Jumps, key: keyof Jumps) => now[key] > SWAP[key] && now[key] > next[key] * (key === 'fill' ? 2 : 1.25);

/** A hand-back is not a hand-off if the same sheet is recut: the paper keeps its shape and its tone. */
const swapsKeepTheShape: Check = (shots) =>
  swaps(shots).flatMap(({ s, from, now, next }) => {
    const over = [
      jumped(now, next, 'shift') ? `its outline jumps ${now.shift.toFixed(2)} units (${next.shift.toFixed(2)} in the next frame)` : '',
      jumped(now, next, 'fill') ? `${now.fill.toFixed(1)} units of fill change (${next.fill.toFixed(1)} in the next frame)` : '',
    ].filter(Boolean);
    return over.length ? [`${at(s)}, ${from} to ${s.current}: ${over.join(', ')}`] : [];
  });

/** Nor does a shadow arrive whole: on the paper or on the page, it grows with the fold that throws it. */
const swapsKeepTheShadows: Check = (shots) =>
  swaps(shots).flatMap(({ s, from, now, next }) => {
    const over = [
      jumped(now, next, 'shadow') ? `${now.shadow.toFixed(1)} units of shadow appear (${next.shadow.toFixed(1)} in the next frame)` : '',
      jumped(now, next, 'ground') ? `the shadow on the page jumps ${now.ground.toFixed(2)}` : '',
    ].filter(Boolean);
    return over.length ? [`${at(s)}, ${from} to ${s.current}: ${over.join(', ')}`] : [];
  });

/**
 * A faceless model lying flat is a blank square: the note's back. It is seen as the note turns over, never as a pause: the rest that used to sit there was seven frames of a rigid, outline-less square before the note came back.
 */
const noBlankRest: Check = (shots) => {
  const faults: string[] = [];
  let run = 0;
  for (const s of shots) {
    run = faceless(s.current) && !folded(s) && Math.abs(s.turn) < 1e-6 ? run + 1 : 0;
    if (run === 3) faults.push(`${at(s)}: the ${s.current} has lain flat and blank for 3 frames`);
  }
  return faults;
};

/** A glint is a highlight in an open eye. Any of it on the lid or the paper is a pale dot on the buddy's cheek. */
const glintsStayInTheEye: Check = (shots) =>
  shots.filter((s) => glintAstray(s.frame) > 0.1).map((s) => `${at(s)} (${s.mood}): ${Math.round(glintAstray(s.frame) * 100)}% of a glint is off its eye`);

const CONTRACTS: Record<string, { says: string; check: Check }> = {
  face: { says: 'the face is never left on a folding sculpture', check: faceStaysOnTheNote },
  props: { says: 'the face\'s props never hang beside a folding sculpture', check: propsGoWithTheFace },
  pad: { says: 'the pad never fades and is never switched while it shows', check: padNeverGhosts },
  swap: { says: 'recutting the sheet keeps its shape', check: swapsKeepTheShape },
  shade: { says: 'no shadow arrives whole with a recut', check: swapsKeepTheShadows },
  rest: { says: 'a blank sheet is never held', check: noBlankRest },
  glint: { says: 'a glint stays in its eye', check: glintsStayInTheEye },
};

/**
 * The contracts the product breaks today, by scenario, each with the package that fixes it. Package 2 (honest
 * hand-offs) emptied its entries: the face (audit V1), the pad (V2), the recut and the blank rest (V3) and the glint
 * (V7) now hold in every scenario. Remove an entry when its test starts to pass: `it.fails` will insist.
 */
const KNOWN: Record<string, Partial<Record<keyof typeof CONTRACTS, string>>> = {};

/** The same, for the scenarios replayed at 20 frames a second. */
const SLOW: typeof KNOWN = {};

// The first test to ask for a scenario plays it, which takes a second or two for the crane.
suite('the product buddy: hand-offs between the note and its folds', { timeout: 30_000 }, () => {
  for (const sc of SCENARIOS) {
    suite(`${sc.name} (${sc.note})`, () => {
      for (const [key, { says, check }] of Object.entries(CONTRACTS)) {
        const known = KNOWN[sc.name]?.[key];
        const run = () => expect(brief(check(shotsOf(sc.name)))).toEqual([]);
        if (known) it.fails(`${says} [known failure: ${known}]`, run);
        else it(says, run);
      }
    });
  }

  // A page under load drops to a third of the rate. The beats that guard a hand-off are counted in frames there,
  // not in time, so a slow frame cannot step over the one in which the pad is covered or the face is put away.
  suite('at 20 frames a second', () => {
    for (const name of ['arrive', 'mistake', 'paused', 'done-held', 'done-then-checking', 'paused-then-checking', 'second-thoughts']) {
      for (const key of ['face', 'pad'] as const) {
        const known = SLOW[name]?.[key];
        const run = () => expect(brief(CONTRACTS[key]!.check(shotsOf(name, 20)))).toEqual([]);
        if (known) it.fails(`${name}: ${CONTRACTS[key]!.says} [known failure: ${known}]`, run);
        else it(`${name}: ${CONTRACTS[key]!.says}`, run);
      }
    }
  });

  // The scenarios are the changes of mood the product makes one at a time. Moods also change in the middle of a
  // fold and in the middle of a beat, in any order, and the hand-offs must hold whatever the order: seeded random
  // sequences, at three frame rates, with and without the arrival and the calm setting.
  it('random changes of mood never break a hand-off', () => {
    let seed = 20261113;
    const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const pick = () => MOODS[Math.floor(random() * MOODS.length)]!;
    const faults: string[] = [];
    for (const fps of [60, 30, 20]) {
      for (let run = 0; run < 12; run++) {
        const m = new BuddyMotion({ mood: pick(), seed: run + 1, calm: random() < 0.25, intro: random() < 0.3 });
        const said: string[] = [m.mood];
        let before = describe(m.pose);
        let frame = 0;
        const step = () => {
          const now = describe(m.step(1 / fps));
          frame++;
          const where = `${fps} fps, ${said.join(' ')}, frame ${frame}`;
          const [was, is] = [padOpacity(before), padOpacity(now)];
          if (is.some((o) => o !== 0 && o !== 1)) faults.push(`${where}: the pad is drawn at ${is.join(' and ')}`);
          if (Math.max(...was) !== Math.max(...is)) {
            const showing = padShowing(Math.max(...was) ? before : now);
            if (showing > SWITCH) faults.push(`${where}: the pad is switched while ${showing.toFixed(1)} units of it show`);
          }
          const shot = { current: m.fold.current, clock: m.fold.clock };
          if (faceless(shot.current) && folded(shot) && faceShown(now) > 0.01) faults.push(`${where}: the face shows on the folding ${shot.current}`);
          if (faceless(shot.current) && folded(shot) && propsShown(now) > 0.01) faults.push(`${where}: a prop shows beside the folding ${shot.current}`);
          before = now;
        };
        for (let change = 2 + Math.floor(random() * 6); change > 0; change--) {
          m.setMood(pick());
          said.push(`${m.mood}@${frame}`);
          // Half the time the next change comes within a few frames: inside a beat, or as a fold opens.
          for (let wait = random() < 0.5 ? Math.floor(random() * 12) : Math.floor(random() * fps * 4); wait > 0; wait--) step();
        }
        m.setMood('clear');
        said.push(`clear@${frame}`);
        for (let i = 0; i < fps * 12; i++) step();
        // Left alone, it always ends as the note on its pad with its face: nothing is left waiting.
        if (!(m.fold.current === 'flat' && m.fold.resting && faceShown(before) === 1 && Math.min(...padOpacity(before)) === 1)) faults.push(`${fps} fps, ${said.join(' ')}: never came to rest (${m.fold.current})`);
      }
    }
    expect(brief(faults)).toEqual([]);
  });

  it('plays every fold the product has, there and back', () => {
    const seen = new Set<PoseName>();
    for (const sc of SCENARIOS) {
      const shots = shotsOf(sc.name);
      for (const s of shots) if (folded(s)) seen.add(s.current);
      // Every scenario ends as it began: the flat note resting on its pad, with its face.
      const last = shots[shots.length - 1]!;
      if (sc.actions[sc.actions.length - 1]?.[1] === 'done') continue;
      expect([sc.name, last.current, last.resting, faceShown(last.frame), ...padOpacity(last.frame)]).toEqual([sc.name, 'flat', true, 1, 1, 1]);
    }
    // The moods' own folds (src/ui/buddy/character.ts, `poseFor`): nothing the product can reach goes unplayed.
    const reachable = new Set<PoseName>(['fan', ...MOODS.map((mood) => poseFor(mood, { since: 0 }))]);
    reachable.delete('flat');
    expect([...seen].sort()).toEqual([...reachable].sort());
  });

  it('keeps its face on through the folds that have one', () => {
    for (const name of ['checking', 'error', 'paused']) {
      const gone = shotsOf(name).filter((s) => !faceless(s.current) && faceShown(s.frame) < 0.99);
      expect(gone.map(at), name).toEqual([]);
    }
  });
});

// --- The recut -------------------------------------------------------------------------------------------------------

/** A model held at the very start of its folds: the sheet as it is the moment it is recut. */
function atStart(name: PoseName) {
  const m = new BuddyMotion({ mood: 'clear', seed: 1, reduced: true });
  m.hold(name, 0);
  return describe(m.step(0));
}
const styleOf = (f: Record<string, string>, key: string, prop: string) => new RegExp(`(?:^|;)${prop}:([^;]+)`).exec(f[key] ?? '')?.[1] ?? '';
/** Every drawn slot's value for one key. */
const slotsOf = (f: Record<string, string>) => Object.keys(f).flatMap((k) => (/^s\d+:display$/.test(k) && f[k] === 'inline' ? [Number(k.slice(1, k.indexOf(':')))] : []));
const numbers = (d: string) => (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);

suite('the product buddy: a cut sheet lying flat is the note', { timeout: 30_000 }, () => {
  /** The folds with no face that the product plays, and the lab's that the sweep covers. */
  const BLANK: readonly PoseName[] = ['fan', 'crane', 'plane', 'helmet', 'fuji', 'boat', 'butterfly', 'cup', 'cicada', 'cat', 'pinwheel', 'masu', 'swan', 'orizuru'];

  for (const name of BLANK) {
    it(`${name}: at the start of its folds it is a blank square in the note's own outline`, () => {
      const f = atStart(name);
      const slots = slotsOf(f);
      expect(slots.length).toBeGreaterThan(2);
      // The rim is the whole outline: one closed line round the square, at full strength.
      expect([f['rim:display'], f['rim:opacity']]).toEqual(['inline', '1']);
      const rim = numbers(f['rim:d']!);
      const on = (v: number) => Math.abs(v - 3.5) < 0.006 || Math.abs(v - 20.5) < 0.006;
      for (let i = 0; i < rim.length; i += 2) expect(on(rim[i]!) || on(rim[i + 1]!), `rim point ${rim[i]} ${rim[i + 1]}`).toBe(true);
      const corners = new Set(rim.flatMap((v, i) => (i % 2 === 0 && on(v) && on(rim[i + 1]!) ? [`${Math.round(v)} ${Math.round(rim[i + 1]!)}`] : [])));
      expect(corners.size).toBe(4);
      for (const i of slots) {
        // No panel has an outline of its own, and none of the model's lines is there yet.
        expect(styleOf(f, `p${i}:style`, 'stroke'), `p${i}`).toBe('none');
        if (f[`e${i}:d`]) expect(styleOf(f, `e${i}:style`, 'opacity'), `e${i}`).toBe('0');
        if (f[`w${i}:d`]) expect(styleOf(f, `w${i}:style`, 'opacity'), `w${i}`).toBe('0');
        // Every panel is the paper's own colour, unlit, and nothing is printed or cast on it.
        expect(styleOf(f, `p${i}:style`, 'fill'), `p${i}`).toBe('var(--gf-buddy-paper, var(--gf-sticky))');
        expect([f[`f${i}:display`], f[`h${i}:display`], f[`r${i}:d`]], `slot ${i}`).toEqual(['none', 'none', '']);
      }
      expect([f['ground:display'], f['sheet0:opacity'], f['sheet1:opacity']]).toEqual(['none', '0', '0']);
    });
  }

  it('the product recuts the note only while it is turned edge-on, where nothing of it shows', () => {
    for (const [scene, model] of [['done-held', 'crane'], ['mistake', 'fan']] as const) {
      const shots = shotsOf(scene);
      const out = shots.findIndex((s) => s.current === model);
      const home = shots.findIndex((s, k) => k > out && s.current !== model);
      expect([shots[out - 1]!.current, shots[home]!.current], scene).toEqual(['flat', 'flat']);
      for (const i of [out, home]) {
        const [before, after] = [shots[i - 1]!, shots[i]!];
        expect(Math.abs(after.turn), `${scene} turned`).toBeCloseTo(90, 6);
        const area = panels(after.frame).reduce((sum, p) => sum + Math.abs(doubleArea(p)) / 2, 0);
        expect(area, `${scene} paper seen in the frame of the recut`).toBeLessThan(0.5);
        // The sheet is uncreased on both sides of it, and its pad is squared up underneath or already gone.
        expect([folded(before) && faceless(before.current), folded(after) && faceless(after.current)], scene).toEqual([false, false]);
      }
      // It turns the whole way over: the face goes round with the paper and is not there on the back.
      expect(faceShown(shots[out]!.frame), scene).toBe(0);
    }
  });

  it('a fold that keeps its face starts as the note too: no line on its cut, the same outline', () => {
    for (const name of ['grip', 'droop'] as const) {
      const f = atStart(name);
      const flat = describe(new BuddyMotion({ mood: 'clear', seed: 1, reduced: true }).step(0));
      // The soft note's edge is drawn through the ends of its folds, so it may differ from the plain one by a hair.
      expect(shift(f, flat), name).toBeLessThan(0.05);
      expect([f['rim:display'], f['rim:opacity']], name).toEqual(['inline', '1']);
      for (const i of slotsOf(f)) {
        expect(styleOf(f, `p${i}:style`, 'stroke'), name).toBe('none');
        // Its cut is closed by laying the panel a hair over its neighbour, a second loop in its outline.
        expect(f[`p${i}:d`]!.match(/M/g)!.length, `${name} panel ${i}`).toBeGreaterThan(1);
      }
      expect(faceShown(f), name).toBe(1);
    }
  });

  it('the beats before and after a fold are short, and the pad is there for all of them but the fold', () => {
    const shots = shotsOf('done-held');
    const cut = shots.find((s) => s.current === 'crane')!;
    // The note gathers itself in about an eighth of a second and is half way over a fifth of a second later.
    expect(cut.t).toBeGreaterThan(GATHER - 0.02);
    expect(cut.t).toBeLessThan(GATHER + TURN_OVER / 2 + 0.06);
    // The pad is there or gone, and only gone from when the note has gathered over it until it is home again.
    const gone = shots.filter((s) => Math.max(...padOpacity(s.frame)) === 0);
    expect(gone.length).toBeGreaterThan(0);
    expect(gone[0]!.t).toBeGreaterThan(GATHER - 0.02);
    for (const s of shots) if (s.current === 'crane') expect(Math.max(...padOpacity(s.frame)), at(s)).toBe(0);
    // Turning home, the note has its face again by the time it is flat, and the pad right after.
    const open = shots.findLast((s) => s.current === 'crane' && folded(s))!;
    const home = shots.find((s) => s.t > open.t && s.current === 'flat' && faceShown(s.frame) === 1 && Math.min(...padOpacity(s.frame)) === 1)!;
    expect(home.t - open.t).toBeLessThan(TURN_OVER + 0.1);
  });
});

suite('the checking and Ideas props', () => {
  it('reads with the magnifier only after the grip lands, and puts it down to jot or think', () => {
    const motion = new BuddyMotion({ mood: 'clear', seed: 2 });
    motion.setMood('checking');
    const scan = new Set<string>();
    let jot = false;
    let ponder = false;
    let before = 0;
    let jump = 0;
    for (let i = 0; i < 720; i++) {
      const pose = motion.step(DT);
      if (pose.pena > 0) jot = true;
      if (pose.think > 0) ponder = true;
      jump = Math.max(jump, Math.abs(pose.magnifier - before));
      const busy = Math.max(pose.pena, pose.ink, pose.think) > 0;
      // Beside the pencil, the ink or a thought it is only ever being put down.
      if (busy) expect(pose.magnifier).toBeLessThanOrEqual(before);
      before = pose.magnifier;
      if (pose.magnifier === 0) continue;
      expect([motion.fold.current, motion.fold.resting]).toEqual(['grip', true]);
      scan.add(describe(pose)['magnifier:transform']!);
    }
    // Picked up and put down over several frames, never in one.
    expect(jump).toBeLessThan(0.15);
    expect(scan.size).toBeGreaterThan(5);
    expect(jot && ponder).toBe(true);
  });

  it('staggers the doodles as Ideas arrives and skips them while it is absent', () => {
    const motion = new BuddyMotion({ mood: 'clear', seed: 2 });
    expect(describe(motion.pose)['idea0:transform']).toBeUndefined();
    expect(scene(motion.pose).ideas.doodles).toEqual([]);
    motion.setMood('curious');
    const first = Array<number>(THOUGHT_DOODLES.doodles.length).fill(-1);
    for (let i = 0; i < 60; i++) {
      const { doodles } = scene(motion.step(DT)).ideas;
      first.forEach((started, j) => {
        // A doodle starts once it is drawn at any size.
        const grow = doodles[j]?.find(([fn]) => fn === 'scale')?.[1] ?? 0;
        if (started < 0 && Number(grow.toFixed(2)) > 0) first[j] = i;
      });
    }
    expect(first.every((at) => at >= 0)).toBe(true);
    expect(first[0]).toBeLessThan(first[first.length - 1]!);
  });
});

// --- The glint -------------------------------------------------------------------------------------------------------

suite('the product buddy: highlights stay in the eyes', () => {
  it('no mood, gaze or blink leaves a glint on the lid or the paper', () => {
    const faults: string[] = [];
    for (const mood of MOODS) {
      const m = new BuddyMotion({ mood, seed: 1, reduced: true });
      for (const gx of [-1.3, -0.6, 0, 0.6, 1.3]) {
        for (const gy of [-1.3, 0, 1.3]) {
          for (const blink of [0, 0.3, 0.6]) {
            const astray = glintAstray(describe({ ...m.step(0), gx, gy, blink }));
            if (astray > 0.05) faults.push(`${mood} looking ${gx} ${gy}, blink ${blink}: ${Math.round(astray * 100)}% off`);
          }
        }
      }
    }
    expect(brief(faults)).toEqual([]);
  });

  it('the open-eyed moods keep theirs, and a lowered lid moves it down or puts it out', () => {
    const at = (mood: (typeof MOODS)[number]) => describe(new BuddyMotion({ mood, seed: 1, reduced: true }).step(0));
    for (const mood of ['clear', 'curious', 'surprised'] as const) expect(Number(at(mood)['glintL:opacity']), mood).toBe(1);
    // The error face's lids come half way down at a slant: what is left of each glint sits below the lid, on the eye.
    const error = at('error');
    expect(glintAstray(error)).toBe(0);
    // Asleep and done, the eyes are shut or smiling arches: no glint at all.
    for (const mood of ['asleep', 'done'] as const) expect(Number(at(mood)['glintL:opacity']), mood).toBe(0);
  });

  it('a glint is white or gone, never a grey dot, all through a change of mood', () => {
    const faded: string[] = [];
    for (const from of MOODS) {
      for (const to of MOODS) {
        if (from === to) continue;
        const m = new BuddyMotion({ mood: from, seed: 1 });
        for (let i = 0; i < 30; i++) m.step(1 / 60);
        m.setMood(to);
        for (let i = 0; i < 40; i++) {
          const f = describe(m.step(1 / 60));
          for (const side of ['L', 'R']) if (!['0', '1'].includes(String(f[`glint${side}:opacity`]))) faded.push(`${from} to ${to}, frame ${i}`);
        }
      }
    }
    expect(brief(faded)).toEqual([]);
  });
});

// --- Timing ----------------------------------------------------------------------------------------------------------

suite('the product buddy: a state is shown for as long as its animation takes', { timeout: 30_000 }, () => {
  const held = () => timeline(shotsOf('done-held'), 'crane');
  const product = () => timeline(shotsOf('done'), 'crane');

  it('the done fold finishes when it is left alone', () => {
    const t = held();
    expect(t.furthest).toBe(t.steps);
    expect(t.folded).not.toBeNull();
    // The engine's own hold (CELEBRATION_FOR) covers the fold and leaves the finished model standing long enough to read.
    expect(t.folded!).toBeLessThan(CELEBRATION_FOR);
    expect(t.held).toBeGreaterThanOrEqual(1.5);
  });

  it('the product shows done for as long as its fold takes', () => {
    expect(held().folded! * 1000).toBeLessThanOrEqual(DONE_FOR);
  });
  it('a rewrite in the product ends with the finished fold on screen', () => {
    const t = product();
    expect(t.furthest).toBe(t.steps);
    // The note turns over first (about 0.4 s), then five folds.
    expect(t.folded!).toBeLessThanOrEqual(1.9);
    expect(t.held).toBeGreaterThanOrEqual(1.5);
  });

  it('the cheer opens its fan and holds it before FAN_FOR is up', () => {
    const t = timeline(shotsOf('mistake'), 'fan');
    expect(t.furthest).toBe(t.steps);
    expect(t.held).toBeGreaterThanOrEqual(0.4);
    const cheer = scenario('mistake').actions.find(([, mood], i, all) => mood === 'clear' && all[i - 1]?.[1] === 'surprised')![0];
    expect(t.folded! - cheer).toBeLessThan(FAN_FOR);
  });

  it('the everyday folds land well inside a second', () => {
    // The corner is curled up, not hinged: it takes a little over half a second.
    expect(timeline(shotsOf('checking'), 'grip').folded!).toBeLessThan(0.6);
    expect(timeline(shotsOf('paused'), 'tucked').folded!).toBeLessThan(0.85);
    // From one fold to another: the curled corner springs open first.
    const error = scenario('error').actions.find(([, mood]) => mood === 'error')![0];
    expect(timeline(shotsOf('error'), 'droop').folded! - error).toBeLessThan(1.1);
  });

  it('a state that needs the face gets it within three quarters of a second', () => {
    // The longest way round: the crane has to open and the note turn back over before there is a face to show.
    const arrives = scenario('done-then-mistake').actions[1]![0];
    expect(faceBackAfter(shotsOf('done-then-mistake'), arrives)).toBeLessThanOrEqual(0.75);
  });

  it('every scenario runs long enough to come back to the note', () => {
    for (const sc of SCENARIOS) {
      const shots = shotsOf(sc.name);
      expect(shots.length, sc.name).toBe(Math.round(sc.seconds / DT) + 1);
    }
  });
});

// --- Steps -----------------------------------------------------------------------------------------------------------

/** One model held and scrubbed through its folds in `n` equal steps, as the lab's scrubber does. */
function scrubbed(name: PoseName, n: number) {
  const m = new BuddyMotion({ mood: 'clear', seed: 1, reduced: true });
  return Array.from({ length: n + 1 }, (_, i) => {
    m.hold(name, i / n);
    return describe(m.step(0));
  });
}

/** The folds the product plays and the lab models the pixel sweep covers (`pnpm buddy:sweep`). */
const SWEPT: readonly PoseName[] = ['grip', 'tucked', 'droop', 'fan', 'crane', 'plane', 'helmet', 'fuji', 'boat', 'butterfly', 'cup', 'cicada', 'cat', 'pinwheel', 'masu', 'swan', 'orizuru'];
const STEPS = 500;
/** The most a whole-drawing opacity may change in 1/500 of a model's folds: 0.004 per 1/1000 of the scrubber. */
const TICK = 0.008;

suite('the product buddy: nothing moves in steps', { timeout: 60_000 }, () => {
  const opacity = (f: Record<string, string>, key: string) => (key === 'ground:opacity' && f['ground:display'] !== 'inline' ? 0 : Number(f[key] ?? 0));

  // Audit V6: opacities were written with two decimals, so the shadow on the page came up in 26 ticks of 0.01 (the
  // plane's "steps" at scrubber 130 to 240 were these, with nothing else moving).
  it('the shadow on the page and the pad change smoothly through every fold', () => {
    const faults: string[] = [];
    for (const name of SWEPT) {
      const frames = scrubbed(name, STEPS);
      for (const key of ['ground:opacity', 'sheet0:opacity', 'sheet1:opacity']) {
        // A value that is rounded holds still and then ticks: look for a tick after a hold.
        let held = 0;
        for (let i = 1; i < frames.length; i++) {
          const step = Math.abs(opacity(frames[i]!, key) - opacity(frames[i - 1]!, key));
          if (step > TICK) faults.push(`${name} ${key} moves ${step.toFixed(4)} at ${i / STEPS}`);
          else if (step > 0 && held >= 3 && step >= 0.0099) faults.push(`${name} ${key} holds for ${held} steps, then ticks ${step.toFixed(4)} at ${i / STEPS}`);
          held = step === 0 ? held + 1 : 0;
        }
      }
    }
    expect(brief(faults)).toEqual([]);
  });

  // Audit V6: a panel's tone had 24 levels each way, 400 steps over one sweep of the plane.
  it('a panel turning to the light changes tone continuously', () => {
    const tones = new Set(Array.from({ length: 201 }, (_, i) => shade('#ffe15a', -1 + i / 100)));
    expect(tones.size).toBeGreaterThan(150);
  });

  // Known failure, package 6 (engine diet), audit M5: the resting note's flex is rounded to 0.035 for a cache, so its
  // outline holds on nine frames in ten and then moves 0.07 to 0.10 units at once: it ticks where it should breathe.
  it('the resting note breathes without ticking', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 3 });
    for (let i = 0; i < 300; i++) m.step(DT);
    const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    let [before, most] = [nums(describe(m.step(DT))['p0:d']!), 0];
    for (let i = 0; i < 1200; i++) {
      const now = nums(describe(m.step(DT))['p0:d']!);
      for (const [k, v] of now.entries()) most = Math.max(most, Math.abs(v - (before[k] ?? v)));
      before = now;
    }
    expect(most).toBeLessThanOrEqual(0.03);
  });
});
