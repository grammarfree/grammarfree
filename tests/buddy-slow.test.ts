/*
  The buddy on a slow page and at small sizes. Its clock runs on real time, so a busy page still sees the whole
  crane inside the done mood, and what is worth drawing at a size is decided in one place (`describe`), so the live
  buddy, the still buddies and the icons agree.
*/
import { describe as group, expect, it } from 'vitest';
import { BuddyMotion, CELEBRATION_FOR, describe, MAGNIFIER_MIN } from '../src/ui/buddy/character';
import { MAGNIFIER } from '../src/ui/buddy/face';
import { stillBuddy } from '../src/ui/buddy/still';

/** Settle on the pad, set `done` and play `seconds` at `fps`, noting each frame's paper and pad. */
function playDone(fps: number, seconds = CELEBRATION_FOR) {
  const m = new BuddyMotion({ mood: 'clear', seed: 7 });
  for (let i = 0; i < 240; i++) m.step(1 / 60);
  m.setMood('done');
  const frames: { t: number; current: string; resting: boolean; tuck: number; pad: number }[] = [];
  for (let i = 1; i <= Math.round(seconds * fps); i++) {
    const p = m.step(1 / fps);
    frames.push({ t: i / fps, current: m.fold.current, resting: m.fold.resting, tuck: p.tuck, pad: p.pad });
  }
  return frames;
}

group('a slow page', () => {
  it.each([60, 30, 20, 15, 10])('at %i fps the crane is folded well inside the celebration', (fps) => {
    const frames = playDone(fps);
    const landed = frames.find((f) => f.current === 'crane' && f.resting);
    expect(landed, 'the crane never finished folding').toBeDefined();
    // At 60 fps it lands in about a second and three quarters, the turn over included; a slow page must not stretch that out.
    expect(landed!.t).toBeLessThan(1.9);
    // And it is then held long enough to read before the mood moves on.
    expect(CELEBRATION_FOR - landed!.t).toBeGreaterThan(1.2);
  });

  it.each([30, 15, 10, 4])('at %i fps a frame shows the pad squared up under the note before it is taken away', (fps) => {
    const frames = playDone(fps, 1);
    const gone = frames.findIndex((f) => f.pad === 0);
    expect(gone).toBeGreaterThan(0);
    const before = frames[gone - 1]!;
    expect(before.pad).toBe(1);
    expect(before.tuck).toBe(1);
  });

  it('a stall is not a leap: one long frame moves the clock at most half a second', () => {
    const m = new BuddyMotion({ mood: 'done', seed: 7 });
    m.step(30);
    expect(m.goal).toBe('crane');
  });
});

group('a buddy mounted part of the way into its mood', () => {
  it('keeps folding the crane when the celebration is under way', () => {
    expect(new BuddyMotion({ mood: 'done', since: 1 }).goal).toBe('crane');
  });

  it('lies flat once the celebration is over', () => {
    const m = new BuddyMotion({ mood: 'done', since: CELEBRATION_FOR, intro: true });
    expect(m.goal).toBe('flat');
    expect(m.fold.goal).toBe('flat');
  });
});

group('what shows at a size', () => {
  const checking = () => {
    const m = new BuddyMotion({ mood: 'checking', reduced: true });
    return m.step(0);
  };

  it(`holds the magnifier from ${MAGNIFIER_MIN} pixels and puts it away below`, () => {
    const p = checking();
    expect(p.magnifier).toBeGreaterThan(0);
    expect(Number(describe(p, MAGNIFIER_MIN)['magnifier:opacity'])).toBeGreaterThan(0);
    const small = describe(p, MAGNIFIER_MIN - 1);
    expect(small['magnifier:opacity']).toBe('0');
    expect(small['magnifier:transform']).toBeUndefined();
  });

  it('keeps the lens on the note however far the eyes look', () => {
    const p = { ...checking(), gx: 1.3, gy: -1.3 };
    expect(describe(p, 88)['magnifier:transform']).toBe('translate(0.8 -0.65)');
  });

  it('the still buddy agrees with the live one', () => {
    expect(stillBuddy('checking', 't', '', null, 88)).toContain(MAGNIFIER.handle);
    expect(stillBuddy('checking', 't', '', null, 16)).not.toContain(MAGNIFIER.handle);
    // A page that sizes it with CSS gets the 88 pixel buddy.
    expect(stillBuddy('checking', 't')).toBe(stillBuddy('checking', 't', '', null, 88));
  });
});
