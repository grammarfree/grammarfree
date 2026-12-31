/*
  The buddy's behaviour: a spring for every number in its face and body, a fold
  player for the paper (origami.ts), clips for the performances, and a small
  scheduler that keeps it alive between them (breathing, blinking, an idle
  shuffle, eyes that follow the pointer or the caret). Nothing here touches the
  DOM: `step(dt)` returns a Pose and `describe(pose)` (scene.ts) turns it into SVG attributes.

  Hand-offs between the note and a fold are honest: the sheet is recut only while it
  lies flat and taut, and the frame before and the frame after are the same picture.
  A fold with no face never shows one (the face is put away in a short beat first and
  comes back after the last fold has opened), and the pad behind is paper, so it
  squares up under the note and is taken away there instead of fading.
  tests/buddy-product.test.ts holds all of this.
*/

import { CHANNELS, CLIPS, ENTER, IDLE, LOOKS, OVERLAYS, ROUTINE, type Channel, type Clip, type ClipName, type Look, type Mark, type Mood } from './clips';
import { clamp, EASE, ease, lerp, rng, sample, Spring, type Key } from './motion';
import { FoldPlayer, poseDef, type ModelName, type PoseDef, type PoseName } from './origami';

import { CELEBRATION_FOR } from './timing';

export type { Mood, PoseName };

/** How much it moves on its own: everything, only what it is telling you, or nothing. */
export type Liveliness = 'lively' | 'calm' | 'still';

export { CELEBRATION_FOR };
/** Seconds the all-clear fan stays open before the note lies flat again. */
export const FAN_FOR = 3.4;
/**
 * Seconds the note takes to gather itself before a fold that leaves the pad: the pad squares up underneath it, the
 * sheet goes taut and, for a fold with no face, the eyes close and the face goes. Only then is the sheet recut.
 */
export const GATHER = 0.12;
/** Seconds the magnifier takes to be picked up or put down. */
const READ_EASE = 0.15;
/** Seconds it takes to settle back afterwards: the pad slides out again, the paper loosens, the face returns and opens its eyes. */
export const SETTLE = 0.2;
/**
 * How far through either beat the pad is fully under the note and the note fully taut. The rest of the beat is at
 * least one frame in which nothing of the pad shows, so taking it away (or putting it back) changes no pixel.
 */
const TUCKED = 0.8;
/** Seconds to a breath, and how much of its angle a folded flap gives with one. */
const BREATH = { awake: 3.6, asleep: 4.2 };
/** How deep each mood breathes, as a share of the note's height. */
const DEPTH = { clear: 0.012, surprised: 0.006, asleep: 0.022 } as { clear: number } & Partial<Record<Mood, number>>;
const LIFT = 0.022;

/** Seconds the note takes to turn over. */
export const TURN_OVER = 0.36;
/** How far over the note is when a fold on its back may start, and when one on its front may. */
const REACH = { back: 0.72, front: 0.2 } as const;

export interface PoseContext {
  /** Seconds since the mood began. */
  since?: number;
  /** The all-clear celebration is playing. */
  cheering?: boolean;
  /** Reduced motion or Still: only poses that read without movement. */
  reduced?: boolean;
}

/**
 * The shape the paper takes for a mood. Everyday moods keep it a soft note with its
 * face on: content, a mistake and checking stay flat (the face does the talking),
 * asleep pulls the bottom of the note up like a blanket and an error lets a corner
 * flop. Done folds a crane for a few seconds, a sculpture with no face
 * that unfolds back into the note; the all-clear opens a fan briefly. Held still,
 * done and the cheer stay flat.
 */
export function poseFor(mood: Mood, { since = Infinity, cheering = false, reduced = false }: PoseContext = {}): ModelName {
  if (cheering && !reduced) return 'fan';
  switch (mood) {
    case 'checking':
      return 'grip';
    case 'curious':
      return 'flat'; // Ideas: face on flat note, thought cloud does the talking
    case 'asleep':
      return 'tucked';
    case 'error':
      return 'droop';
    case 'done':
      // A crane needs the folding to read; held still, the happy face says it.
      return reduced || since >= CELEBRATION_FOR ? 'flat' : 'crane';
    default:
      return 'flat';
  }
}

/** How loose the paper hangs for each mood: a post-it is not cardboard, so it bows, curls and droops with how it feels. */
const FLEX: Record<Mood, Pose['flex']> = {
  clear: { bow: 0.12, curl: 0.05, sag: 0 },
  checking: { bow: 0.1, curl: 0, sag: 0 }, // grip pose handles the corner fold
  curious: { bow: 0.12, curl: 0.05, sag: 0 }, // flat note, thought cloud does the talking
  surprised: { bow: -0.12, curl: 0.3, sag: 0 },
  asleep: { bow: 0.5, curl: 0, sag: 0.55 },
  error: { bow: 0.25, curl: 0, sag: 0.95 },
  done: { bow: 0.1, curl: 0.3, sag: 0 },
};

type Offsets = Record<Channel, number>;
const offsets = () => Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Offsets;

function playClip(name: ClipName, t: number, out: Offsets) {
  const clip: Clip = CLIPS[name];
  for (const ch of CHANNELS) {
    const keys = clip.tracks[ch];
    out[ch] = keys ? sample(keys, t) : 0;
  }
}

/** Stiffness and damping per number: eyes snap with a little overshoot, brows bounce, the mouth is supple, the z's drift. */
const TUNE: Record<keyof Look, readonly [w: number, z: number]> = {
  elx: [20, 0.6], ely: [20, 0.6], erx: [20, 0.6], ery: [20, 0.6],
  ew: [22, 0.6], elh: [24, 0.55], erh: [24, 0.55],
  ltl: [22, 0.6], ltr: [22, 0.6], lsl: [18, 0.7], lsr: [18, 0.7], lbl: [16, 0.7], lbr: [16, 0.7],
  cl: [20, 0.55], cr: [20, 0.55], tl: [18, 0.6], tr: [18, 0.6],
  mx: [18, 0.55], my: [18, 0.55], mw: [18, 0.55], mb: [18, 0.55], mwave: [14, 0.6], mt: [18, 0.55], mo: [18, 0.7],
  magnifier: [14, 0.7],
  ideas: [12, 0.6],
  zz: [5, 1],
  rot: [14, 0.5], sy: [14, 0.5], by: [14, 0.5],
};
const KEYS = Object.keys(TUNE) as (keyof Look)[];

/** The paper: which pose it is in, how far each fold has gone, and how far it has turned towards the pose's view. */
export interface PaperState {
  name: PoseName;
  angles: number[];
  amount: number;
  /** How far its wings are beaten from where they were folded, as a share of that fold. */
  flap?: number;
}

/** The frame to draw: every face number, the body, the paper and the props, already blended. */
export interface Pose extends Omit<Look, 'by'> {
  x: number; y: number; sx: number;
  /** Where it is looking, -1..1. */
  gx: number; gy: number;
  /** 3D lean: yaw (left/right tilt), pitch (forward/back tilt), z (depth pop/recede). */
  yaw: number; pitch: number; z: number;
  /** A blink, 0 (open) to 1 (shut), when the eyes are a sagging line; a little below 0 they are extra wide. */
  blink: number;
  paper: PaperState;
  /** How much the printed face shows: all of it on the note and the folds that keep it, none on a fold with no face. */
  face: number;
  /** How far the paper is swung about its upright middle, in degrees: the note turns over to be folded from its back. */
  turn: number;
  /** How soft the paper is right now: bow (middle sags), curl (top-right lifts), sag (right edge hangs). */
  flex: { bow: number; curl: number; sag: number };
  /**
   * The pad behind: whether it is there (1 or 0, never between: paper does not fade), how far it has squared up under
   * the note on its way out or back (0 as it rests, 1 hidden behind the note), how far it fans out and how far its top
   * sheet flicks up.
   */
  pad: number; tuck: number; fan: number; riffle: number;
  /** The thought bubbles, 0 to 1. */
  think: number;
  /** The pencil: whether it is out, how far it has written, whether its mark shows, and what it writes. */
  pena: number; pen: number; ink: number; mark: Mark;
  /** How far through its sparkles, 0 to 1 (0 is none). */
  spark: number;
  /** Seconds, for anything that floats. */
  time: number;
}

const BRIDGE = 0.18;
/** The longest frame the clock takes in one go: anything slower is a stall (a busy tab, a sleeping laptop). */
const MAX_FRAME = 0.5;
/** The longest frame a spring takes in one go. */
const SPRING_FRAME = 1 / 20;
const PROPS = new Set<Channel>(['pen', 'pena', 'ink']);
/** Shut fast, held a moment, opened slower and a touch too wide before it settles. */
const BLINK: readonly Key[] = [[0, 0, EASE.in], [0.07, 1], [0.1, 1, EASE.out], [0.22, -0.1, EASE.smooth], [0.36, 0]];

export interface MotionOptions {
  mood: Mood;
  seed?: number;
  /** Snap between faces and poses with no movement at all. */
  reduced?: boolean;
  /** Arrive by unfolding. */
  intro?: boolean;
  /** Skip the idle performances (blinking, breathing and reactions remain). */
  calm?: boolean;
  /** Seconds the mood has already lasted, for a buddy mounted part of the way into it (0, a mood just begun). */
  since?: number;
}

export class BuddyMotion {
  mood: Mood;
  reduced: boolean;
  calm: boolean;
  /** Set when a still buddy has changed and needs redrawing. */
  dirty = true;

  private time = 0;
  private since = 0;
  private spring = {} as Record<keyof Look, Spring>;
  private scale: Spring;
  private press = new Spring(0, 24, 0.5);
  private peekSpring = new Spring(0, 14, 0.55);
  /** A wobble and a squash, kicked when a fold lands. */
  private wobble = new Spring(0, 15, 0.22);
  private thud = new Spring(0, 22, 0.3);
  /** The paper's softness: slow springs, so it settles like a sheet and not like a hinge. */
  private flexes = { bow: new Spring(0, 9, 0.5), curl: new Spring(0, 8, 0.45), sag: new Spring(0, 7, 0.4) };
  private gazeX = new Spring(0, 18, 0.8);
  private gazeY = new Spring(0, 18, 0.8);
  /** 3D lean springs: yaw (left/right), pitch (forward/back), z (depth). */
  private leanYaw = new Spring(0, 10, 0.65);
  private leanPitch = new Spring(0, 10, 0.65);
  private leanZ = new Spring(0, 16, 0.5);
  private aim: { x: number; y: number } | null = null;
  /** The hand-off beats, 0 to 1: how far the pad has tucked under a taut note, and how far the note has turned over. */
  private tuck = 0;
  private over = 0;
  /** How far the magnifier is held up, 0 to 1. It eases, so it is never snapped in or out. */
  private reading = 0;
  private random: ReturnType<typeof rng>;
  readonly fold: FoldPlayer;

  private shot: { name: ClipName; t: number } | null = null;
  private idle: { name: ClipName; t: number } | null = null;
  private bag: ClipName[] = [];
  private lastIdle: ClipName | null = null;
  private routineAt = 0;
  private rest = 1.5;

  private blinkIn: number;
  private blinkT = -1;
  private blinkAgain = false;

  private bridgeT = BRIDGE;
  private bridgeFrom = offsets();
  private combined = offsets();
  private layer = offsets();
  private mark: Mark = 'jot';

  /** Its breathing: how far round the breath is, how deep, and how awake it is (1) or asleep (0). Each eases from mood to mood. */
  private lungs: { phase: number; depth: number; awake: number };

  readonly pose: Pose;

  constructor({ mood, seed = 1, reduced = false, intro = false, calm = false, since = 0 }: MotionOptions) {
    this.mood = mood;
    this.since = Math.max(0, since);
    this.lungs = { phase: 0, depth: DEPTH[mood] ?? DEPTH.clear, awake: mood === 'asleep' ? 0 : 1 };
    this.reduced = reduced;
    this.calm = calm;
    this.random = rng(seed);
    this.blinkIn = this.random.between(1.2, 3);
    for (const k of KEYS) this.spring[k] = new Spring(LOOKS[mood][k], ...TUNE[k]);
    this.scale = new Spring(1, 18, 0.45);
    const goal = poseFor(mood, { reduced: reduced || calm, since: this.since });
    this.fold = new FoldPlayer(goal);
    this.fold.onSettle = (dir) => this.land(dir);
    if (intro && !reduced) {
      // It arrives folded up and opens out to face you.
      this.scale.x = 0.6;
      this.shot = { name: 'unfold', t: 0 };
      if (goal !== 'tucked') {
        this.fold.from('tucked', 0.85);
        this.fold.set(goal);
      } else this.fold.from('tucked', 0);
    }
    [this.tuck, this.over] = this.handoff();
    this.pose = {
      ...LOOKS[mood], x: 0, y: 0, sx: 1, gx: 0, gy: 0, yaw: 0, pitch: 0, z: 0, blink: 0,
      paper: { name: goal, angles: [], amount: 0 }, face: 1, turn: 0, flex: { bow: 0, curl: 0, sag: 0 }, pad: 1, tuck: 0, fan: 0, riffle: 0,
      think: 0, pena: 0, pen: 0, ink: 0, mark: 'jot', spark: 0, time: 0,
    };
    this.resetIdle();
    this.step(0);
  }

  /** A pose held whatever the mood, for the buddy lab (see `hold`). */
  private pinned: PoseName | null = null;
  /** How far through the held pose's folds the paper is, for scrubbing in the lab; null plays them. */
  private scrubbed: number | null = null;

  /** The pose the paper is heading for. */
  get goal(): PoseName {
    if (this.pinned) return this.pinned;
    const cheering = !this.calm && this.shot?.name === 'cheer' && this.shot.t >= 0.35 && this.shot.t < FAN_FOR;
    return poseFor(this.mood, { since: this.since, cheering, reduced: this.reduced || this.calm });
  }

  setMood(next: Mood) {
    if (next === this.mood) return;
    const prev = this.mood;
    this.mood = next;
    this.since = 0;
    this.dirty = true;
    const look = LOOKS[next];
    if (this.reduced) {
      for (const k of KEYS) this.spring[k].snap(look[k]);
      this.fold.snap(this.goal);
      return;
    }
    // Falling asleep is slow and waking is brisk.
    const pace = next === 'asleep' ? 0.45 : prev === 'asleep' ? 1.25 : 1;
    for (const k of KEYS) {
      const s = this.spring[k];
      s.to = look[k];
      s.w = TUNE[k][0] * pace;
    }
    this.bridge();
    this.resetIdle();
    this.rest = this.random.between(1.4, 2.6);
    // Everything fixed is a small celebration; nothing found is only relief.
    const fixed = next === 'clear' && (prev === 'curious' || prev === 'surprised');
    // A calm buddy folds no crane, so nothing takes off: it only cheers.
    const enter = this.calm && next === 'done' ? 'cheer' : ENTER[next];
    this.shot = { name: prev === 'asleep' ? 'wake' : fixed ? 'cheer' : enter, t: 0 };
    // A change of heart happens behind a blink: one expression shuts and the next opens.
    this.blinkT = next === 'asleep' ? -1 : 0;
    this.blinkAgain = false;
  }

  setReduced(reduced: boolean) {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    this.dirty = true;
    if (!reduced) return;
    for (const k of KEYS) this.spring[k].snap(LOOKS[this.mood][k]);
    this.shot = this.idle = null;
    this.blinkT = -1;
    this.scale.snap(1);
    this.fold.snap(this.goal);
  }

  /**
   * The buddy lab's hold: the paper in `pose` whatever the mood, `at` of the way through its folds (0 flat, 1 done)
   * or playing them (null). `hold(null)` follows the mood again. Holding the same place again fits the folds to a
   * model that was redefined since, which may have more or fewer of them.
   */
  hold(pose: PoseName | null, at: number | null = null) {
    const { fits } = this.fold;
    if (pose === this.pinned && at === this.scrubbed && at === null && fits) return;
    this.pinned = pose;
    this.scrubbed = at;
    this.dirty = true;
    if (pose && at !== null) this.fold.scrub(pose, at);
    else if (this.reduced || !fits) this.fold.snap(this.goal);
  }
  /** `hold` with the pose changed alone (scripts/buddy-measure.ts). */
  pin(pose: PoseName | null) {
    this.hold(pose, this.scrubbed);
  }
  /** `hold` with the place in the folds changed alone (scripts/buddy-measure.ts). */
  scrub(at: number | null) {
    this.hold(this.pinned, at);
  }

  setCalm(calm: boolean) {
    if (calm === this.calm) return;
    this.calm = calm;
    this.bridge();
    this.resetIdle();
  }

  /** Where its attention is, -1..1 on each axis relative to the buddy, or null when nothing draws its eye. */
  look(at: { x: number; y: number } | null) {
    this.aim = at;
  }

  /** Something new for it to point out: a short hop. */
  bump() {
    this.perform('nudge');
  }

  /** One fewer to fix: it ticks it off, over anything but a celebration. */
  tick() {
    if (this.shot?.name !== 'cheer') this.perform('tick', true);
  }

  /** It had to get out of the way of the text. */
  dodge() {
    this.perform('dodge', true);
    // Recede in z when dodging.
    if (!this.reduced) this.leanZ.v -= 1.2;
  }

  /** The pointer arrived. */
  greet() {
    this.perform('hello');
    // Pop forward in z to greet.
    if (!this.reduced) this.leanZ.v += 1.5;
  }

  /** The pointer is over it: the pad behind fans out. */
  peek(on: boolean) {
    if (!this.reduced) this.peekSpring.to = on ? 1 : 0;
  }

  /** Squash while pressed, pop on release. */
  pressed(down: boolean) {
    if (!this.reduced) this.press.to = down ? 1 : 0;
  }

  /**
   * Where the two hand-off beats are heading, each 0 or 1: the pad tucked under the note (for a fold that leaves the
   * pad) and the note turned over (a fold with no face is made from the note's back). While the sheet is folded, the
   * fold it is in decides. Once it lies flat, the fold it is heading for does.
   */
  private handoff(): [tuck: number, over: number] {
    const fold = this.fold;
    const flat = fold.clock.every((c) => c <= 0);
    const def: PoseDef = poseDef(flat ? fold.goal : fold.current);
    return [def.pad < 1 ? 1 : 0, def.faceless ? 1 : 0];
  }

  /**
   * Move the hand-off beats on by `dt` and say what the sheet must wait for. Leaving, the pad squares up first and then
   * the note turns over; coming back, the note turns first and then gets its pad. The note is recut only as it passes
   * edge-on, where neither side shows, and it stops there once however slow the frames, as it does at `TUCKED`: one
   * frame always shows the pad fully hidden before the next takes it away.
   */
  private beat(dt: number) {
    const [tuck, over] = this.handoff();
    const next: PoseDef = poseDef(this.fold.goal);
    const now: PoseDef = poseDef(this.fold.current);
    const tucked = this.tuck >= 1;
    if (tuck > this.tuck) this.tuck = Math.min(1, this.tuck + dt / GATHER, this.tuck < TUCKED ? TUCKED : 1);
    else if (tuck < this.tuck && this.over <= 0) this.tuck = tucked ? TUCKED : Math.max(0, this.tuck - dt / SETTLE);
    if (over > this.over && (this.tuck >= 1 || tuck < 1)) this.over = Math.min(1, this.over + dt / TURN_OVER, this.over < 0.5 ? 0.5 : 1);
    else if (over < this.over) this.over = Math.max(0, this.over - dt / TURN_OVER, this.over > 0.5 ? 0.5 : 0);
    const leaving = next.pad < 1 && this.tuck < 1;
    // Only a note turned edge-on can become the other side of itself.
    const turning = !!next.faceless !== !!now.faceless && this.over !== 0.5;
    this.fold.hold = {
      recut: leaving || turning,
      start: leaving || (next.pad >= 1 && this.tuck >= 1) || (next.faceless ? this.over < REACH.back : this.over > REACH.front),
    };
  }

  /** A fold landed: the paper wobbles and settles. */
  private land(dir: 1 | -1) {
    if (this.reduced) return;
    this.wobble.v += dir * 28;
    this.thud.v -= 0.9;
  }

  private perform(name: ClipName, always = false) {
    if (this.reduced || this.mood === 'asleep') return;
    if (this.shot && !always) return;
    if (this.shot) this.bridge();
    this.shot = { name, t: 0 };
  }

  /** Blend from wherever the clips are now, so a change of plan never jumps. */
  private bridge() {
    this.bridgeFrom = { ...this.combined };
    this.bridgeT = 0;
  }

  /** Carry the breath on: a change of mood slows or deepens the breath it is in, and never cuts it off. */
  private breathe(dt: number) {
    const { lungs } = this;
    const near = 1 - Math.exp(-3 * dt);
    const awake = this.mood === 'asleep' ? 0 : 1;
    lungs.awake += (awake - lungs.awake) * near;
    lungs.depth += ((DEPTH[this.mood] ?? DEPTH.clear) - lungs.depth) * near;
    lungs.phase += (dt * Math.PI * 2) / lerp(BREATH.asleep, BREATH.awake, lungs.awake);
  }

  private resetIdle() {
    this.bag = [];
    this.routineAt = 0;
    this.idle = this.mood === 'checking' ? { name: this.calm ? 'scan' : ROUTINE[0]!, t: 0 } : null;
  }

  step(dt: number): Pose {
    // The clock runs on real time, so a slow page still finishes a fold inside its mood; only a stall is cut short.
    dt = Math.min(dt, MAX_FRAME);
    const reduced = this.reduced;
    if (!reduced && dt > 0) this.advance(dt);
    if (!reduced) this.breathe(dt);
    // Held still, anything floating rests mid-float instead of drifting.
    this.time = reduced ? 1.1 : this.time + dt;

    const p = this.pose;
    const sp = this.spring;
    const b = reduced ? offsets() : this.combined;
    const out = p as unknown as Record<string, number>;
    for (const k of KEYS) if (k !== 'by') out[k] = sp[k].x;

    // Expressions a clip blends in: thinking first, then joy over it.
    const think = clamp(b.think, 0, 1);
    const joy = clamp(b.joy, 0, 1);
    if (think > 0) for (const [k, v] of Object.entries(OVERLAYS.think)) out[k] = lerp(out[k]!, v, think);
    if (joy > 0) for (const [k, v] of Object.entries(OVERLAYS.joy)) out[k] = lerp(out[k]!, v, joy);

    // The paper.
    const fold = this.fold;
    const def: PoseDef = poseDef(fold.current);
    const amount = fold.amount();
    const angles = fold.angles();
    // A flap is held up by nothing but its crease, so it lifts and sinks a little with each breath.
    if (!reduced && !def.faceless && amount > 0) {
      const lift = 1 - LIFT * (1 + Math.sin(this.lungs.phase - 0.5));
      for (let i = 0; i < angles.length; i++) angles[i]! *= lift;
    }
    p.paper = { name: fold.current, angles, amount, flap: def.flies ? b.flap : 0 };
    // Held still or scrubbed, there are no beats: the sheet is simply in the state its fold needs.
    if (reduced || (this.pinned && this.scrubbed !== null)) [this.tuck, this.over] = this.handoff();
    // The face is printed on the note's front. A fold with none is made from its back, so the note turns over to it and
    // the face goes round with the paper; nothing fades.
    p.face = def.faceless ? 0 : 1;
    const swung = ease(EASE.smooth, this.over);
    p.turn = def.faceless ? (swung - 1) * 180 : swung * 180;
    // The pad is paper too: it squares up under the note and is taken away only while the note covers all of it.
    p.tuck = ease(EASE.smooth, clamp(this.tuck / TUCKED, 0, 1));
    p.pad = this.tuck >= 1 ? 0 : 1;

    const live = reduced ? 0 : 1;
    const flying = def.flies ? amount * live : 0;
    const breath = live * Math.sin(this.lungs.phase) * this.lungs.depth;
    const sway = live * this.lungs.awake * Math.sin(this.time * 0.9) * 0.35;
    const grow = this.scale.x;
    const squeeze = this.press.x;
    const thud = this.thud.x;

    p.x = b.x + flying * Math.sin(this.time * 1.3) * 0.5;
    // Turning over, it lifts off the page a little.
    const hop = Math.sin(Math.PI * swung) * 0.9;
    p.y = sp.by.x + b.y - hop + flying * Math.sin(this.time * 2.2) * 0.6;
    p.rot = p.rot + b.rot + sway + this.wobble.x + flying * Math.sin(this.time * 1.7) * 3;
    // Soft paper: it settles into the mood's shape, breathes a little and ripples when something lands.
    // Held still it keeps the mood's flex but without the breathing/wobble animation.
    // Gathered for a fold that leaves the pad, it is taut: a flat square, which is what the fold is cut from.
    const softBase = (def.faceless ? 0 : 1) * (1 - p.tuck) ** 2;
    const soft = softBase * live;
    const flex = FLEX[this.mood];
    p.flex = {
      bow: softBase * flex.bow + soft * (this.flexes.bow.x - flex.bow + Math.sin(this.time * 1.7) * 0.05 + this.wobble.x * 0.05 - thud * 0.4),
      curl: softBase * flex.curl + soft * (this.flexes.curl.x - flex.curl + Math.sin(this.time * 1.1 + 1) * 0.07 + this.wobble.x * 0.04),
      sag: softBase * flex.sag + soft * (this.flexes.sag.x - flex.sag + Math.sin(this.time * 0.8) * 0.05),
    };
    p.sy = (p.sy + b.sy + breath + thud) * grow * (1 - 0.1 * squeeze);
    p.sx = (1 + b.sx - breath * 0.5 - thud * 0.6) * grow * (1 + 0.08 * squeeze);

    // Eyes already shut (arches) don't blink.
    const shut = this.blinkT >= 0 ? sample(BLINK, this.blinkT) : 0;
    const upright = clamp(1 - Math.max(p.cl, p.cr, p.lbl), 0, 1);
    p.blink = clamp(shut * upright + b.lid * 0.7, -0.5, 1);
    // A lifted brow reads as a wider eye.
    p.elh *= 1 - b.bl * 0.22;
    p.erh *= 1 - b.br * 0.22;
    // What goes with the face goes with it: no z's, magnifier or doodles beside a fold that has no face.
    p.zz = clamp(p.zz, 0, 1) * p.face;
    // The magnifier is picked up once the grip lands, put down as the pencil, the ink or a thought comes in, and
    // picked up again as they go. It eases over READ_EASE either way; held still, it snaps.
    const holds = fold.resting ? (poseDef(fold.current).props ?? []) : [];
    const read = holds.includes('magnifier') && b.pena === 0 && b.ink === 0 && think === 0 ? 1 : 0;
    this.reading = reduced ? read : read > this.reading ? Math.min(read, this.reading + dt / READ_EASE) : Math.max(read, this.reading - dt / READ_EASE);
    p.magnifier = clamp(p.magnifier, 0, 1) * p.face * this.reading;
    p.ideas = holds.includes('ideas') ? clamp(p.ideas, 0, 1) * p.face : 0;

    // A yawn or a snore opens the mouth into an O.
    const mo = clamp(b.mo, 0, 1);
    if (mo > 0) {
      p.mw = lerp(p.mw, 0.6, mo * 0.7);
      p.mb = lerp(p.mb, 0, mo);
      p.mo = Math.max(p.mo, mo);
    }

    p.gx = clamp(this.gazeX.x + b.gx, -1.3, 1.3);
    p.gy = clamp(this.gazeY.x + b.gy, -1.3, 1.3);
    // 3D lean: the buddy tilts toward where it's looking and pops/recedes on greet/dodge.
    p.yaw = live * this.leanYaw.x;
    p.pitch = live * this.leanPitch.x;
    p.z = live * this.leanZ.x;
    p.think = think;

    p.fan = clamp(b.fan + this.peekSpring.x, -0.2, 1.4);
    p.riffle = clamp(b.riffle, 0, 1);

    p.pena = clamp(b.pena, 0, 1);
    p.pen = clamp(b.pen, 0, 1);
    p.ink = clamp(b.ink, 0, 1);
    p.mark = this.mark;
    p.spark = clamp(b.spark, 0, 1);
    p.time = this.time;
    return p;
  }

  private advance(dt: number) {
    this.since += dt;
    // Springs lag behind a slow frame instead of leaping: a kick or a squash should still be seen to happen.
    const ds = Math.min(dt, SPRING_FRAME);
    for (const k of KEYS) this.spring[k].step(ds);
    this.scale.step(ds);
    this.press.step(ds);
    this.peekSpring.step(ds);
    this.wobble.step(ds);
    this.thud.step(ds);
    for (const k of ['bow', 'curl', 'sag'] as const) {
      this.flexes[k].to = FLEX[this.mood][k];
      this.flexes[k].step(ds);
    }
    if (this.pinned && this.scrubbed !== null) this.fold.scrub(this.pinned, this.scrubbed);
    else {
      this.fold.set(this.goal);
      // The hand-off beats run first, and the sheet is not recut until the one it needs is over. When the last fold
      // of a model opens in this frame, the way back starts in it too, so the sheet does not lie blank for a wait.
      const lying = () => this.fold.clock.every((c) => c <= 0);
      const was = lying();
      this.beat(dt);
      this.fold.step(dt, this.calm ? 0.85 : 1);
      if (!was && lying()) this.beat(0);
    }

    const watching = this.mood !== 'asleep' && this.aim;
    // While checking it only glances at you; its eyes belong to the page.
    const pull = this.mood === 'checking' ? 0.35 : 1;
    this.gazeX.to = watching ? this.aim!.x * pull : 0;
    this.gazeY.to = watching ? this.aim!.y * pull : 0;
    this.gazeX.step(ds);
    this.gazeY.step(ds);
    // 3D lean follows gaze: yaw tilts left/right, pitch tilts forward/back.
    this.leanYaw.to = this.gazeX.x * 4;
    this.leanPitch.to = this.gazeY.x * -3;
    this.leanYaw.step(ds);
    this.leanPitch.step(ds);
    this.leanZ.step(ds);

    // Performances run first; idling waits its turn.
    if (this.shot) {
      // Start the reaction once its subject is visible. Taking off belongs to the finished crane.
      const ready = this.shot.name === 'launch'
        ? !!poseDef(this.fold.current).flies && this.fold.resting
        : this.shot.name === 'cheer' || this.mood === 'done' || this.over <= REACH.front;
      if (ready) this.shot.t += dt;
      if (this.shot.t >= CLIPS[this.shot.name].dur) {
        this.shot = null;
        this.rest = Math.max(this.rest, 0.8);
      }
    } else if (this.idle) {
      this.idle.t += dt;
      if (this.idle.t >= CLIPS[this.idle.name].dur) this.nextIdle();
    } else if (this.mood !== 'checking' && !this.calm) {
      this.rest -= dt;
      if (this.rest <= 0) this.startIdle();
    }

    this.tickBlink(dt);

    const layer = this.layer;
    const mix = offsets();
    const idle: Clip | null = this.idle && CLIPS[this.idle.name];
    const shot: Clip | null = this.shot && CLIPS[this.shot.name];
    if (this.idle) playClip(this.idle.name, this.idle.t, mix);
    if (this.shot && shot) {
      playClip(this.shot.name, this.shot.t, layer);
      // Body movements add up; there is only one pencil, so a performance takes it.
      for (const ch of CHANNELS) mix[ch] = (PROPS.has(ch) && shot.tracks[ch] ? 0 : mix[ch]) + layer[ch];
    }
    const mark = shot?.mark ?? idle?.mark;
    if (mark) this.mark = mark;
    this.bridgeT = Math.min(BRIDGE, this.bridgeT + dt);
    const w = ease(EASE.out, this.bridgeT / BRIDGE);
    for (const ch of CHANNELS) this.combined[ch] = lerp(this.bridgeFrom[ch], mix[ch], w);
  }

  /** Checking goes round its routine without a pause; other moods rest between performances. */
  private nextIdle() {
    if (this.mood === 'checking') {
      const routine = this.calm ? (['scan'] as const) : ROUTINE;
      this.bridge();
      this.routineAt = (this.routineAt + 1) % routine.length;
      this.idle = { name: routine[this.routineAt]!, t: 0 };
      return;
    }
    this.idle = null;
    this.rest = this.mood === 'asleep' ? this.random.between(2.5, 6) : this.random.between(1.4, 3.6);
  }

  private startIdle() {
    if (!this.bag.length) {
      const pool = [...IDLE[this.mood]];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(this.random.next() * (i + 1));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
      }
      this.bag = pool;
    }
    const at = this.bag.findIndex((n) => n !== this.lastIdle);
    const [name] = this.bag.splice(at < 0 ? 0 : at, 1);
    if (!name) return;
    this.lastIdle = name;
    this.idle = { name, t: 0 };
  }

  private tickBlink(dt: number) {
    if (this.mood === 'asleep') return;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      if (this.blinkT >= BLINK[BLINK.length - 1]![0]) {
        this.blinkT = -1;
        this.blinkIn = this.blinkAgain ? 0.1 : this.random.between(2.2, 5.4) * (this.mood === 'surprised' ? 1.8 : 1);
        this.blinkAgain = false;
      }
      return;
    }
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkT = 0;
      this.blinkAgain = this.random.next() < 0.18;
    }
  }
}

export * from './scene';
