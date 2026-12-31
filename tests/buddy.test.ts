import { describe as suite, expect, it } from 'vitest';
import { BuddyMotion, CELEBRATION_FOR, CREASE, describe, FAN_FOR, cutsOf, poseFor, seamsOf } from '../src/ui/buddy/character';
import { CLIPS, ENTER, IDLE, LOOKS, type Mood, ROUTINE } from '../src/ui/buddy/clips';
import { EASE, ease, rng, sample, Spring } from '../src/ui/buddy/motion';
import { POSE_NAMES, POSES } from '../src/lab/models';
import { build, render } from '../src/ui/buddy/origami';
import { useDraft } from '../src/lab/models';

const MOODS = Object.keys(LOOKS) as Mood[];
const run = (m: BuddyMotion, seconds: number, hz = 60) => {
  for (let i = 0; i < seconds * hz; i++) m.step(1 / hz);
};

suite('spring', () => {
  it('settles on its target, overshooting only when underdamped', () => {
    const calm = new Spring(0, 16, 1, 1);
    const lively = new Spring(0, 16, 0.4, 1);
    let calmMax = 0;
    let livelyMax = 0;
    for (let i = 0; i < 240; i++) {
      calm.step(1 / 60);
      lively.step(1 / 60);
      calmMax = Math.max(calmMax, calm.x);
      livelyMax = Math.max(livelyMax, lively.x);
    }
    expect(calm.x).toBeCloseTo(1, 3);
    expect(lively.x).toBeCloseTo(1, 3);
    expect(calmMax).toBeLessThanOrEqual(1.0001);
    expect(livelyMax).toBeGreaterThan(1.1);
  });

  it('stays stable through one very long frame', () => {
    const s = new Spring(0, 30, 0.3, 1);
    s.step(1);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x)).toBeLessThan(5);
  });
});

suite('easing and keyframes', () => {
  it('runs from 0 to 1 and can overshoot', () => {
    for (const e of Object.values(EASE)) {
      expect(ease(e, 0)).toBe(0);
      expect(ease(e, 1)).toBe(1);
    }
    const peak = Math.max(...Array.from({ length: 50 }, (_, i) => ease(EASE.pop, i / 50)));
    expect(peak).toBeGreaterThan(1.05);
  });

  it('is monotonic for a plain ease', () => {
    let last = -1;
    for (let i = 0; i <= 100; i++) {
      const y = ease(EASE.smooth, i / 100);
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
  });

  it('samples keyframes, holding the ends', () => {
    const keys = [[0, 0], [1, 10], [2, 4]] as const;
    expect(sample(keys, -1)).toBe(0);
    expect(sample(keys, 1)).toBeCloseTo(10);
    expect(sample(keys, 3)).toBe(4);
    expect(sample(keys, 0.5)).toBeGreaterThan(0);
    expect(sample(keys, 0.5)).toBeLessThan(10);
  });

  it('has a seeded random source', () => {
    const a = rng(7);
    const b = rng(7);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
  });
});

suite('clips', () => {
  it('start and end at rest, so they can be stacked and chained', () => {
    for (const [name, clip] of Object.entries(CLIPS)) {
      for (const [channel, keys] of Object.entries(clip.tracks)) {
        const ends = [sample(keys, 0), sample(keys, clip.dur)];
        // The pencil's stroke and the sparkles are one-shot progress, finished (and unseen) at 1;
        // the mark shows as far as the stroke has written, so it may be up before the stroke starts.
        const tracks: Partial<Record<string, Parameters<typeof sample>[0]>> = clip.tracks;
        const written = (t: number) => sample(tracks.pen ?? [[0, 0]], t);
        // The checking routine blends one clip into the next, so its eyes can start and end anywhere on the field.
        const roams = ROUTINE.includes(name as never) && (channel === 'gx' || channel === 'gy');
        if (channel === 'pen' || channel === 'spark') expect([0, 1]).toContain(ends[1]);
        // A clip may turn the paper right round: whole turns are upright again.
        else if (channel === 'rot') expect(Math.abs(ends[1]! % 360), `${name}.${channel} ends at rest`).toBeCloseTo(0, 5);
        else if (!roams) expect(ends[1], `${name}.${channel} ends at rest`).toBeCloseTo(0, 5);
        // The intro is the one clip that starts away from rest: the note opens out of a fold.
        const unseen = (channel === 'ink' && written(0) === 0) || name === 'unfold' || roams;
        if (!unseen) expect(ends[0], `${name}.${channel} starts at rest`).toBeCloseTo(0, 5);
        expect(keys[keys.length - 1]![0], `${name}.${channel} ends with the clip`).toBeLessThanOrEqual(clip.dur);
      }
    }
  });

  it('is available for every mood', () => {
    for (const mood of MOODS) {
      expect(CLIPS[ENTER[mood]]).toBeDefined();
      for (const name of IDLE[mood]) expect(CLIPS[name]).toBeDefined();
    }
  });
});

suite('the buddy', () => {
  it('draws the face of the mood it starts in', () => {
    for (const mood of MOODS) {
      const m = new BuddyMotion({ mood, reduced: true });
      expect(m.pose.mx).toBe(LOOKS[mood].mx);
      expect(m.pose.zz).toBe(LOOKS[mood].zz);
    }
  });

  it('morphs into the next mood, then rests on it', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 3 });
    m.setMood('surprised');
    run(m, 3);
    const want = LOOKS.surprised;
    for (const k of ['elh', 'erh', 'ew', 'ltl', 'mw', 'mb', 'mo'] as const) expect(m.pose[k], k).toBeCloseTo(want[k], 1);
  });

  it('passes through in-between faces on the way, never jumping', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 3 });
    run(m, 2);
    m.setMood('surprised');
    let last = m.pose.elh;
    let jump = 0;
    for (let i = 0; i < 120; i++) {
      const el = m.step(1 / 60).elh;
      jump = Math.max(jump, Math.abs(el - last));
      last = el;
    }
    expect(jump).toBeLessThan(0.25);
  });

  it('cheers when the last suggestion is fixed', () => {
    const m = new BuddyMotion({ mood: 'curious', seed: 7 });
    run(m, 2);
    m.setMood('clear');
    let spark = 0;
    for (let i = 0; i < 90; i++) spark = Math.max(spark, m.step(1 / 60).spark);
    expect(spark).toBeGreaterThan(0.3);
    expect(m.pose.mw).toBeGreaterThan(LOOKS.clear.mw);
  });

  it('flips its pages, jots and ponders while checking, and only scans when calm', () => {
    const busy = new BuddyMotion({ mood: 'checking', seed: 6 });
    const seen = { riffle: 0, pen: 0, think: 0 };
    for (let i = 0; i < 60 * 20; i++) {
      const p = busy.step(1 / 60);
      seen.riffle = Math.max(seen.riffle, p.riffle);
      seen.pen = Math.max(seen.pen, p.pena);
      seen.think = Math.max(seen.think, p.think);
    }
    expect(seen.riffle).toBeGreaterThan(0.6);
    expect(seen.pen).toBeGreaterThan(0.9);
    expect(seen.think).toBeGreaterThan(0.9);

    const calm = new BuddyMotion({ mood: 'checking', seed: 6, calm: true });
    let pen = 0;
    for (let i = 0; i < 60 * 20; i++) pen = Math.max(pen, calm.step(1 / 60).pena);
    expect(pen).toBe(0);
  });

  it('ticks off a fix with its pencil, and hops aside when it moves', () => {
    const m = new BuddyMotion({ mood: 'curious', seed: 1 });
    run(m, 2);
    m.tick();
    let ink = 0;
    for (let i = 0; i < 60; i++) {
      const p = m.step(1 / 60);
      if (p.mark === 'tick') ink = Math.max(ink, p.ink);
    }
    expect(ink).toBeGreaterThan(0.9);
    run(m, 2);
    m.dodge();
    let top = 0;
    for (let i = 0; i < 40; i++) top = Math.min(top, m.step(1 / 60).y);
    expect(top).toBeLessThan(-1);
  });

  it('closes its eyes and shows its z\'s asleep, and keeps them open awake', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 5 });
    m.setMood('asleep');
    run(m, 4);
    // Its eyes close into sleepy arcs.
    expect(m.pose.lbl).toBeGreaterThan(0.95);
    expect(m.pose.elh).toBeLessThan(1.5);
    expect(m.pose.zz).toBeGreaterThan(0.95);
    m.setMood('clear');
    run(m, 3);
    expect(m.pose.zz).toBeLessThan(0.05);
    // Mid-blink it can be briefly shut, but never rests that way.
    const lids: number[] = [];
    for (let i = 0; i < 600; i++) lids.push(m.step(1 / 60).blink);
    expect(m.pose.lbl).toBeLessThan(0.1);
    expect(Math.min(...lids)).toBeLessThanOrEqual(0.01);
    expect(lids.filter((l) => l > 0.5).length).toBeLessThan(60);
  });

  it('blinks on its own', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 11 });
    let blinks = 0;
    let shut = false;
    for (let i = 0; i < 60 * 30; i++) {
      const closed = m.step(1 / 60).blink > 0.9;
      if (closed && !shut) blinks++;
      shut = closed;
    }
    expect(blinks).toBeGreaterThanOrEqual(4);
    expect(blinks).toBeLessThanOrEqual(20);
  });

  it('changes its mind behind one blink', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 2 });
    run(m, 1);
    m.setMood('curious');
    const lids = Array.from({ length: 60 }, () => m.step(1 / 60).blink > 0.9);
    // Shut within a tenth of a second, and shut only the once.
    expect(lids.indexOf(true)).toBeLessThan(6);
    expect(lids.filter((shut, i) => shut && !lids[i - 1])).toHaveLength(1);
  });

  it('hops when startled and settles back', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 2 });
    run(m, 2);
    m.setMood('surprised');
    let top = 0;
    for (let i = 0; i < 40; i++) top = Math.min(top, m.step(1 / 60).y);
    expect(top).toBeLessThan(-1.5);
    run(m, 3);
    expect(Math.abs(m.pose.y - LOOKS.surprised.by)).toBeLessThan(0.3);
  });

  it('is deterministic for a seed', () => {
    const a = new BuddyMotion({ mood: 'curious', seed: 9 });
    const b = new BuddyMotion({ mood: 'curious', seed: 9 });
    for (let i = 0; i < 600; i++) {
      expect(describe(a.step(1 / 60))).toEqual(describe(b.step(1 / 60)));
    }
  }, 20_000);

  it('looks toward the pointer, but not while checking or asleep', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 4 });
    m.look({ x: 1, y: 0 });
    run(m, 1.2);
    // Clips may add a glance of their own on top.
    expect(m.pose.gx).toBeGreaterThan(0.5);
    const asleep = new BuddyMotion({ mood: 'asleep', seed: 4 });
    asleep.look({ x: 1, y: 0 });
    run(asleep, 2);
    expect(Math.abs(asleep.pose.gx)).toBeLessThan(0.2);
  });

  it('scans back and forth while checking', () => {
    const m = new BuddyMotion({ mood: 'checking', seed: 6 });
    const xs: number[] = [];
    for (let i = 0; i < 60 * 5; i++) xs.push(m.step(1 / 60).gx);
    expect(Math.min(...xs)).toBeLessThan(-0.6);
    expect(Math.max(...xs)).toBeGreaterThan(0.6);
  });

  it('does not move at all under reduced motion, and snaps between faces', () => {
    const m = new BuddyMotion({ mood: 'clear', reduced: true });
    m.setMood('surprised');
    const still = describe(m.step(0));
    run(m, 2);
    expect(describe(m.pose)).toEqual(still);
    expect(m.pose.mb).toBe(LOOKS.surprised.mb);
    expect(m.pose.rot).toBe(LOOKS.surprised.rot);
    expect(m.dirty).toBe(true);
  });

  it('produces a finite description in every mood, whatever the frame time', () => {
    for (const mood of MOODS) {
      const m = new BuddyMotion({ mood, seed: 8, intro: true });
      for (const dt of [0, 1 / 240, 1 / 60, 0.5, 2]) {
        for (const value of Object.values(describe(m.step(dt)))) expect(value).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('folds its paper for the mood, and lies flat when content', () => {
    const settle = (mood: Mood) => {
      const m = new BuddyMotion({ mood: 'clear', seed: 12 });
      run(m, 1);
      m.setMood(mood);
      run(m, 2);
      return m;
    };
    expect(settle('curious').fold.current).toBe('flat'); // Ideas: face on flat note, thought cloud does the talking
    expect(settle('asleep').fold.current).toBe('tucked');
    expect(settle('error').fold.current).toBe('droop');
    const done = settle('done');
    expect(done.fold.current).toBe('crane');
    // The folded crane has no face.
    expect(done.pose.face).toBeLessThan(0.05);
    // After a few seconds it opens back out into the note, and the face returns.
    run(done, CELEBRATION_FOR + 4);
    expect(done.fold.current).toBe('flat');
    expect(done.pose.face).toBe(1);
    const clear = settle('clear');
    expect(clear.fold.current).toBe('flat');
    expect(clear.fold.resting).toBe(true);
  });

  it('holds a magnifier with a grip fold while it checks', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 2 });
    m.setMood('checking');
    run(m, 4);
    expect(m.fold.current).toBe('grip');
    expect(m.pose.face).toBe(1);
  });

  it('hides its face while a sculpture folds, and brings it back as it opens', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 5 });
    run(m, 1);
    m.hold('crane');
    let hidden = false;
    for (let i = 0; i < 60 * 6; i++) {
      const p = m.step(1 / 60);
      if (p.paper.name === 'crane' && p.paper.angles.some((a) => a > 0.3)) {
        hidden = true;
        // As soon as the first fold is well under way the face is already gone.
        if (m.fold.clock[0]! > 0.3) expect(p.face).toBeLessThan(0.05);
      }
    }
    expect(hidden).toBe(true);
    m.hold(null);
    run(m, 12);
    expect(m.fold.current).toBe('flat');
    expect(m.pose.face).toBe(1);
  });

  it('opens a fan for the all-clear, then lies flat again', () => {
    const m = new BuddyMotion({ mood: 'curious', seed: 7 });
    run(m, 3);
    m.setMood('clear');
    let fanned = false;
    for (let i = 0; i < 60 * FAN_FOR; i++) if (m.step(1 / 60).paper.name === 'fan') fanned = true;
    expect(fanned).toBe(true);
    run(m, 4);
    expect(m.fold.current).toBe('flat');
    expect(m.fold.resting).toBe(true);
  });

  it('snaps to a still pose under reduced motion, with no crane or fan', () => {
    const m = new BuddyMotion({ mood: 'clear', reduced: true });
    m.setMood('curious');
    expect(m.fold.current).toBe('flat'); // Ideas: face on flat note, thought cloud does the talking
    expect(m.fold.resting).toBe(true);
    m.setMood('checking');
    run(m, 3);
    expect(m.fold.current).toBe('grip');
    m.setMood('clear');
    expect(m.fold.current).toBe('flat');
    // Switching to reduced mid-fold lands on the pose at once.
    const live = new BuddyMotion({ mood: 'clear', seed: 1 });
    live.setMood('asleep');
    run(live, 0.1);
    live.setReduced(true);
    expect(live.fold.current).toBe('tucked');
    expect(live.fold.resting).toBe(true);
  });

  it('under Still, a new mood redraws its own face whatever it changed from, held fold or not', () => {
    // The corner and panel buddies take a new mood on the same motion; the face must follow it.
    const FACE = /^(look|eyes|eye[LR]|glint[LR]|mouth|specs):/;
    const face = (f: Record<string, string>) => Object.fromEntries(Object.entries(f).filter(([k]) => FACE.test(k)));
    for (const pin of [null, 'droop', 'boat'] as const) {
      for (const from of MOODS) {
        for (const to of MOODS) {
          const m = new BuddyMotion({ mood: from, reduced: true });
          m.pin(pin);
          m.setMood(to);
          const fresh = new BuddyMotion({ mood: to, reduced: true });
          fresh.pin(pin);
          expect(face(describe(m.step(0))), `${from} to ${to}, held ${pin}`).toEqual(face(describe(fresh.step(0))));
        }
      }
    }
    // Lively, then switched to Still (how the lab starts), then a new mood.
    const m = new BuddyMotion({ mood: 'clear', seed: 3, intro: true });
    run(m, 0.2);
    m.setReduced(true);
    m.setMood('error');
    expect(face(describe(m.step(0)))).toEqual(face(describe(new BuddyMotion({ mood: 'error', reduced: true }).step(0))));
  });

  it('prints the face on a facet in every held fold but the sculptures, at rest and still', () => {
    for (const pose of POSE_NAMES) {
      for (const reduced of [true, false]) {
        const m = new BuddyMotion({ mood: 'error', reduced, seed: 4 });
        m.pin(pose);
        run(m, 4);
        const f = describe(m.step(0));
        const printed = Object.keys(f).filter((k) => /^f\d+:display$/.test(k) && f[k] === 'inline');
        if ('faceless' in POSES[pose] && POSES[pose].faceless) expect(Number(f['look:opacity']), pose).toBeLessThan(0.05);
        else {
          expect(printed.length, `${pose}, reduced ${reduced}`).toBeGreaterThan(0);
          expect(Number(f['look:opacity'])).toBe(1);
        }
      }
    }
  });

  it('fans the pad behind it when the pointer arrives', () => {
    const m = new BuddyMotion({ mood: 'clear', seed: 1, calm: true });
    run(m, 2);
    const before = m.pose.fan;
    m.peek(true);
    run(m, 0.6);
    expect(m.pose.fan).toBeGreaterThan(before + 0.8);
    m.peek(false);
    run(m, 1.5);
    expect(Math.abs(m.pose.fan)).toBeLessThan(0.05);
  });
});

suite('mood to pose', () => {
  it('maps every mood to a pose', () => {
    expect(poseFor('clear')).toBe('flat');
    expect(poseFor('surprised')).toBe('flat');
    expect(poseFor('curious')).toBe('flat'); // Ideas: face on flat note, thought cloud does the talking
    expect(poseFor('asleep')).toBe('tucked');
    expect(poseFor('error')).toBe('droop');
    expect(poseFor('checking')).toBe('grip');
    expect(poseFor('done', { since: 0 })).toBe('crane');
    expect(poseFor('done', { since: CELEBRATION_FOR })).toBe('flat');
  });

  it('grips the magnifier while checking, and celebrates with a fan', () => {
    expect(poseFor('checking', { since: 0 })).toBe('grip');
    expect(poseFor('checking', { since: 10 })).toBe('grip');
    expect(poseFor('clear', { cheering: true })).toBe('fan');
  });

  it('keeps to still poses when reduced', () => {
    expect(poseFor('checking', { since: 10, reduced: true })).toBe('grip');
    expect(poseFor('clear', { cheering: true, reduced: true })).toBe('flat');
    for (const mood of MOODS) expect(poseFor(mood, { reduced: true })).not.toMatch(/crane|fan/);
  });
});

suite('fold playback', () => {
  it('keeps the happy note visible throughout a calm rewrite', () => {
    const m = new BuddyMotion({ mood: 'clear', calm: true });
    m.setMood('done');
    for (let i = 0; i < 60 * CELEBRATION_FOR; i++) {
      expect(m.step(1 / 60).face).toBe(1);
      expect(m.fold.current).toBe('flat');
    }
  });

  it('keeps a sculpture panel\'s selective seams when it is bent', () => {
    const def = POSES.crane;
    try {
      const open = new BuddyMotion({ mood: 'done', seed: 5 });
      run(open, 6);
      const drawn = (flex: number, faceless: boolean) => {
        useDraft('crane', { ...def, faceless });
        const pose = { ...open.pose, paper: { name: 'crane' as const, angles: def.sculpt!.steps.map(() => 1), amount: 1 }, flex: { bow: flex, curl: flex, sag: flex } };
        return Object.entries(describe(pose)).filter(([k, v]) => /^e\d+:d$/.test(k) && v).length;
      };
      expect(drawn(0.6, false)).toBe(drawn(0, false));
    } finally {
      useDraft('crane', null);
    }
  });

  it('draws sculpture creases as one opaque colour, so shared edges and corners do not blotch', () => {
    const def = POSES.crane;
    const open = new BuddyMotion({ mood: 'done', seed: 5 });
    run(open, 6);
    // The first fold well over, laid flat, and the later folds.
    for (const angles of [[0.6, 0, 0, 0, 0], [1, 0, 0, 0, 0], [1, 1, 0.5, 0, 0], [1, 1, 1, 1, 1]]) {
      const pose = { ...open.pose, paper: { name: 'crane' as const, angles: def.sculpt!.steps.map((_, i) => angles[i] ?? 0), amount: 1 } };
      const f = describe(pose);
      const drawn = Object.keys(f).filter((k) => /^e\d+:d$/.test(k) && f[k]);
      expect(drawn.length, `${angles}`).toBeGreaterThan(0);
      for (const k of drawn) {
        const style = f[k.replace(':d', ':style')]!;
        // Not translucent, and the same line on every panel.
        expect(style, `${angles}: ${k}`).toBe(`fill:none;stroke:${CREASE}`);
        expect(style).not.toMatch(/rgb\(|\/\s*0\./);
      }
    }
  });
});

suite('seam strokes', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
  it('joins edges that run on from each other into one stroke', () => {
    expect(seamsOf(sq, [true, true, true, true])).toBe('M0 0L10 0L10 10L0 10Z');
    // A gap starts the stroke at the hidden edge's end: edges 1 and 2 run together, edge 3 is hidden, edge 0 follows.
    expect(seamsOf(sq, [true, true, true, false])).toBe('M0 0L10 0L10 10L0 10');
    expect(seamsOf(sq, [true, false, true, false])).toBe('M10 10L0 10M0 0L10 0');
  });
  it('draws nothing when no edge shows', () => {
    expect(seamsOf(sq, [false, false, false, false])).toBe('');
  });
});

suite('cut strokes', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
  it('strokes only the hidden edges', () => {
    expect(cutsOf(sq, [true, true, true, true], 0.1)).toBe('');
    expect(cutsOf(sq, [false, false, false, false], 0.1)).toBe('M0 0L10 0M10 0L10 10M10 10L0 10M0 10L0 0');
  });
  it('stops short of an end that meets a shown edge, so a crease drawn earlier is not barred across', () => {
    // Edge 1 (10,0 to 10,10) is the only cut. Both its ends meet a shown edge: trimmed by half a stroke width each.
    expect(cutsOf(sq, [true, false, true, true], 0.1)).toBe('M10 0.05L10 9.95');
    // Two cuts in a row meet each other, not a crease: only the far ends are trimmed.
    expect(cutsOf(sq, [true, false, false, true], 0.1)).toBe('M10 0.05L10 10M10 10L0.05 10');
  });
});
