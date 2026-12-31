/*
  The buddy's motion toolkit: a fixed-step spring, cubic-bezier easing that may
  overshoot, keyframe tracks and a seeded random source. No DOM in here, so the
  character built on top of it can be tested by stepping time by hand.
*/

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const SUBSTEP = 1 / 120;

/**
 * A damped spring, integrated semi-implicitly in sub-steps of at most 1/120s so
 * a slow frame can't blow it up. Retargeting keeps the velocity, so a change of
 * mind mid-motion curves instead of jumping. `w` is stiffness, `z` damping:
 * below 1 it overshoots (alive), at 1 it settles without overshoot (calm).
 */
export class Spring {
  v = 0;
  constructor(
    public x: number,
    public w = 16,
    public z = 0.7,
    public to = x,
  ) {}

  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-2 * this.z * this.w * this.v - this.w * this.w * (this.x - this.to)) * h;
      this.x += this.v * h;
    }
  }

  snap(x: number) {
    this.x = this.to = x;
    this.v = 0;
  }

  get rest() {
    return Math.abs(this.x - this.to) < 1e-3 && Math.abs(this.v) < 1e-2;
  }
}

/** A cubic-bezier easing as in CSS, except y may leave 0..1: that is where overshoot comes from. */
export type Ease = readonly [x1: number, y1: number, x2: number, y2: number];

export const EASE = {
  fold: [0.3, 1.35, 0.55, 1],
  smooth: [0.42, 0, 0.58, 1],
  /** A flap brought down on the paper: it is still moving when it lands. */
  crease: [0.5, 0, 0.8, 0.8],
  /** Paper carried over by a hand and let go: it leaves softly, runs a touch past and drifts back. */
  curl: [0.36, 0, 0.3, 1.12],
  out: [0.2, 0.8, 0.2, 1],
  in: [0.55, 0, 0.85, 0.4],
  /** Leaves fast and overshoots its target before settling. */
  pop: [0.3, 1.5, 0.5, 1],
} as const satisfies Record<string, Ease>;

/**
 * A flap settling like paper, not a hinge: a damped spring that leaves slowly, swings past its end by a few percent
 * and comes back. `bounce` runs from 0 (critically damped: no overshoot, like a plain ease) to 1 (about 12% over).
 * It starts at 0 and ends at exactly 1.
 */
export function settle(t: number, bounce = 0.75): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const z = 1 - 0.5 * clamp(bounce, 0, 1);
  // The decay is fixed (the swing has died away by the end of the window); damping sets how much it overshoots.
  const k = 4.4;
  const wn = k / z;
  const wd = wn * Math.sqrt(Math.max(0, 1 - z * z));
  const spring = (u: number) => (wd < 1e-6 ? 1 - (1 + wn * u) * Math.exp(-wn * u) : 1 - Math.exp(-k * u) * (Math.cos(wd * u) + (k / wd) * Math.sin(wd * u)));
  // The spring is a hair short of 1 at the end of its window: close the difference smoothly so the end is exact.
  return spring(t) + (1 - spring(1)) * t * t * (3 - 2 * t);
}

/** How far through its time a crisp fold is when the flap lands; what is left is the finger pressing the crease. */
export const PRESS = 0.84;
/**
 * A flap folded flat: it swings over, gathers speed and stops dead against the paper beneath, and the crease is pressed
 * before anything else moves. It has no soft landing, which is what makes a fold read as crisp.
 */
export const crease = (t: number) => ease(EASE.crease, t / PRESS);

const axis = (a: number, b: number, s: number) => {
  const u = 1 - s;
  return 3 * u * u * s * a + 3 * u * s * s * b + s * s * s;
};

/** Eased progress for t in 0..1: solve x(s) = t, then read y(s). */
export function ease(e: Ease, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const [x1, y1, x2, y2] = e;
  let s = t;
  for (let i = 0; i < 6; i++) {
    const err = axis(x1, x2, s) - t;
    if (Math.abs(err) < 1e-5) return axis(y1, y2, s);
    const u = 1 - s;
    const d = 3 * u * u * x1 + 6 * u * s * (x2 - x1) + 3 * s * s * (1 - x2);
    if (Math.abs(d) < 1e-6) break;
    s -= err / d;
  }
  if (s < 0 || s > 1 || Math.abs(axis(x1, x2, s) - t) > 1e-4) {
    let lo = 0;
    let hi = 1;
    s = t;
    for (let i = 0; i < 24; i++) {
      if (axis(x1, x2, s) < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
  }
  return axis(y1, y2, s);
}

/** A keyframe: time in seconds, value, and the easing of the segment that starts here. */
export type Key = readonly [t: number, v: number, e?: Ease];

export function sample(keys: readonly Key[], t: number): number {
  const first = keys[0]!;
  if (t <= first[0]) return first[1];
  const last = keys[keys.length - 1]!;
  if (t >= last[0]) return last[1];
  let i = 0;
  while (keys[i + 1]![0] <= t) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  return lerp(a[1], b[1], ease(a[2] ?? EASE.smooth, (t - a[0]) / (b[0] - a[0])));
}

/** A small seeded generator (mulberry32), so idle behaviour is reproducible in tests. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, between: (lo: number, hi: number) => lo + (hi - lo) * next() };
}
