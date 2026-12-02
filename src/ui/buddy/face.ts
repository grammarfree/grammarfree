/*
  The buddy's face: a few solid shapes in the paper's ink, nothing else.

  Two eyes carry every feeling. An eye is a soft block (a rounded oblong) that a
  straight lid can cut from the top, a bowed lid can close, and a raised lower lid can push up
  from below until it is a happy arch. A small white glint keeps it alive and
  follows the gaze. A little mouth finishes it, and a pair of glasses can go on for checking. One visual language
  for every mood: only these numbers change, so any face morphs into any other.

  Everything is in the buddy's 24-unit space and in the face's own frame, centred on
  (12, 12) with the eyes a little above the middle. Placement on the paper (where
  the face sits on a folded model) is origami's business: it prints this whole
  group on one panel and moves it with that panel.
*/

import { clamp, lerp } from './motion';
import { n2 as n } from './format';

/** The numbers for one eye. Centre, half-size, and what covers it. */
export interface Eye {
  x: number;
  y: number;
  /** Half-width and half-height. */
  w: number;
  h: number;
  /** How much of the top the lid covers, 0 to 1. */
  lid: number;
  /** The lid's slant in degrees, positive tilting its inner end down (cross), negative its outer end down (sad). */
  slant: number;
  /** The lid's bow: positive sags in the middle (sleepy), negative arches (wide awake). */
  bow: number;
  /** How far the cheek pushes up from below, 0 to 1: the eye becomes a happy arch. */
  cheek: number;
  /** Tilt of the whole eye in degrees. */
  tilt: number;
}

const N = 16;
/** Squareness of the eye's block: 2 is an ellipse, higher is more of a rounded block. */
const SQUARE = 3;

type Pt = [number, number];

/** A smooth open curve through `pts` (Catmull-Rom as cubic beziers), without the leading M. */
function through(pts: Pt[]) {
  let d = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(i + 2, pts.length - 1)]!;
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d;
}

/**
 * The eye's outline around its own centre, as a closed path of smooth curves. `side`
 * is -1 for the left eye and 1 for the right, so a slant turns the same way on both
 * ("inner end down"). `squash` flattens it for a blink.
 */
export function eyePath(e: Eye, side: -1 | 1, squash = 1) {
  const w = Math.max(e.w, 0.05);
  const h = Math.max(e.h * squash, 0.05);
  const slant = Math.tan((e.slant * Math.PI) / 180);
  const top: Pt[] = [];
  const bottom: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    // Denser towards the ends, where the outline turns fastest.
    const u = -Math.cos((i / N) * Math.PI);
    const x = u * w;
    const block = h * (1 - Math.abs(u) ** SQUARE) ** (1 / SQUARE);
    // The lid is a line across the eye (slanted, bowed) that its top edge cannot rise above.
    const lidY = -h + 2 * h * e.lid + -side * x * slant + e.bow * (1 - u * u) * h;
    let t = Math.max(-block, lidY);
    let b = block;
    if (e.cheek > 0) {
      // A raised lower lid leaves a crescent of even thickness, bent into an arch: a happy eye.
      b = Math.min(b, -block + lerp(4 * h, 0.95, e.cheek));
      const shift = e.cheek * h * 0.95 * u * u;
      t += shift;
      b += shift;
    }
    const lo = Math.min(t, b);
    const hi = Math.max(t, b);
    // Where the lid has covered everything the eye is a hairline, so a shut eye is still drawn.
    const mid = (lo + hi) / 2;
    const thin = hi - lo < 0.04;
    top.push([x, thin ? mid - 0.02 : t]);
    bottom.push([x, thin ? mid + 0.02 : b]);
  }
  const c = Math.cos((e.tilt * Math.PI) / 180);
  const s = Math.sin((e.tilt * Math.PI) / 180);
  const turn = (q: Pt): Pt => [q[0] * c - q[1] * s, q[0] * s + q[1] * c];
  const upper = top.map(turn);
  const lower = bottom.reverse().map(turn);
  return `M${n(upper[0]![0])} ${n(upper[0]![1])}${through(upper)}L${n(lower[0]![0])} ${n(lower[0]![1])}${through(lower)}Z`;
}

/** How much of an eye shows once its lid and blink are in: a glint only belongs on an eye that is open. */
export function openness(e: Eye, squash = 1) {
  return clamp((1 - e.lid) * squash * (1 - e.cheek) * (1 - clamp(e.bow, 0, 1)), 0, 1);
}

/**
 * The glint's place in the eye (from the eye's centre, as drawn: the blink's squash is already in it) and its radius:
 * up and to the outer corner, drifting with the gaze. It is a highlight in the eye, so it is kept wholly on the part
 * of the eye that shows: under a lowered or slanted lid it slides down to stay inside, and where the opening is too
 * shallow to hold it, it goes. A glint half on the lid reads as a pale dot on the buddy's cheek.
 */
export function glint(e: Eye, side: -1 | 1, gx: number, gy: number, squash = 1) {
  const open = openness(e, squash);
  const r = clamp(Math.min(e.w, e.h) * 0.3, 0.3, 0.62);
  const w = Math.max(e.w, 0.05);
  const h = Math.max(e.h * squash, 0.05);
  const x = side * e.w * 0.15 - e.w * 0.18 + gx * e.w * 0.28;
  const wanted = (lerp(-e.h * 0.28, -e.h * 0.1, e.lid) + gy * e.h * 0.2) * squash;
  // The eye's opening where the glint sits: its own block, cut from above by the lid (see `eyePath`). Both edges are
  // taken at the glint's two sides as well as its middle, since a slanted lid is lower at one of them.
  const slant = Math.tan((e.slant * Math.PI) / 180);
  let [top, bottom] = [-Infinity, Infinity];
  for (const at of [x - r, x, x + r]) {
    const u = clamp(at / w, -1, 1);
    const block = h * (1 - Math.abs(u) ** SQUARE) ** (1 / SQUARE);
    let t = Math.max(-block, -h + 2 * h * e.lid + -side * at * slant + e.bow * (1 - u * u) * h);
    let b = block;
    if (e.cheek > 0) {
      // A raised lower lid cuts it from below as well, and bends what is left into an arch.
      b = Math.min(b, -block + lerp(4 * h, 0.95, e.cheek));
      const shift = e.cheek * h * 0.95 * u * u;
      t += shift;
      b += shift;
    }
    top = Math.max(top, t);
    bottom = Math.min(bottom, b);
  }
  // Room for the whole dot and a little ink round it; below that it fades out over a third of its own size.
  const need = r * 1.15;
  const room = (bottom - top) / 2;
  const y = room >= need ? clamp(wanted, top + need, bottom - need) : (top + bottom) / 2;
  const fits = clamp((room - need * 0.85) / (need * 0.3), 0, 1);
  // The eye can be tilted as a whole; the glint turns with it.
  const [c, s] = [Math.cos((e.tilt * Math.PI) / 180), Math.sin((e.tilt * Math.PI) / 180)];
  return {
    x: x * c - y * s,
    y: x * s + y * c,
    r,
    opacity: clamp((open - 0.45) / 0.35, 0, 1) * fits,
  };
}

/**
 * The mouth as one closed shape: corners `w` either side (the right one raised by
 * `-tilt`), bowed by `bow` (positive smiles), rippled by `wave` and opened by
 * `open`. Closed, both lips run together into a single curve.
 */
export function mouthPath(w: number, bow: number, wave: number, tilt: number, open: number) {
  w = Math.max(w, 0.05);
  const ly = -tilt / 2;
  const ry = tilt / 2;
  const at = (f: number) => lerp(ly, ry, f);
  const k = 4 / 3;
  const up = (bow - open * 0.9) * k;
  const lo = (bow + open * 0.9) * k;
  const x = w / 3;
  return (
    `M${n(-w)} ${n(ly)}` +
    `C${n(-x)} ${n(at(1 / 3) + up + wave)} ${n(x)} ${n(at(2 / 3) + up - wave)} ${n(w)} ${n(ry)}` +
    `C${n(x)} ${n(at(2 / 3) + lo - wave)} ${n(-x)} ${n(at(1 / 3) + lo + wave)} ${n(-w)} ${n(ly)}Z`
  );
}

/**
 * The magnifying glass, held by the folded corner (grip pose) while checking.
 * The corner acts as an arm/hand gripping the handle. The lens hovers over
 * the text as if the buddy is reading carefully.
 */
export const MAGNIFIER = {
  /** The lens: centre, radius, stroke width. */
  lens: { x: 16.6, y: 15.4, r: 2.0, width: 0.65 },
  /** The handle: extends toward the folded corner grip point. */
  handle: 'M18.1 16.9L19.6 18.4',
  handleWidth: 0.8,
  /** A subtle shine across the lens. */
  shine: 'M15.5 14.8Q15.8 14.2 16.4 14.2',
} as const;

/**
 * Thought doodles: a playful cloud of colorful graphical icons that burst out
 * when the buddy has ideas. Each doodle is a simple SVG path with a color.
 * The cloud appears scattered around the note during curious/idea mood.
 */
/** Marks drawn on the paper: the paper's own ink over its own colour, so they hold up on every paper in both themes. */
const ideaInk = (percent: number) =>
  `color-mix(in srgb, var(--gf-sticky-ink) ${percent}%, var(--gf-sticky))`;

export const THOUGHT_DOODLES = {
  /** Each doodle: a path, stroke width, and fill/stroke color. */
  doodles: [
    { d: 'M0 -1.4L0.35 -0.5L1.3 -0.5L0.55 0.1L0.8 1.1L0 0.55L-0.8 1.1L-0.55 0.1L-1.3 -0.5L-0.35 -0.5Z', color: ideaInk(50), fill: true },
    { d: 'M0 1L-1 0Q-1.3 -0.7 -0.6 -1Q0 -1.4 0 -0.6Q0 -1.4 0.6 -1Q1.3 -0.7 1 0Z', color: ideaInk(70), fill: true },
    { d: 'M0 -1.5L0.25 -0.25L1.5 0L0.25 0.25L0 1.5L-0.25 0.25L-1.5 0L-0.25 -0.25Z', color: ideaInk(35), fill: true },
    { d: 'M-0.55 0.55C-0.55 0.15 -1.15 -0.1 -1.15 -0.85A1.15 1.15 0 0 1 1.15 -0.85C1.15 -0.1 0.55 0.15 0.55 0.55L0.48 1.05L-0.48 1.05ZM-0.4 1.25H0.4L0.25 1.5H-0.25Z', color: ideaInk(55), fill: true },
    { d: 'M-0.85 -1.1Q-0.85 -1.9 0 -1.9Q0.9 -1.9 0.9 -1.1Q0.9 -0.55 0.3 -0.15L0.3 0.25H-0.3V-0.45Q0.3 -0.75 0.3 -1.1Q0.3 -1.4 0 -1.4Q-0.3 -1.4 -0.3 -1.1ZM-0.3 0.65H0.3V1.25H-0.3Z', color: ideaInk(70), fill: true },
    { d: 'M0 -1.6L0.2 0.35L-0.2 0.35ZM0 0.95A0.25 0.25 0 1 1 0 1.45A0.25 0.25 0 1 1 0 0.95', color: ideaInk(55), fill: true },
    { d: 'M0.2 -1.5L-0.9 0.2H-0.15L-0.45 1.5L0.9 -0.35H0.1L0.55 -1.5Z', color: ideaInk(35), fill: true },
    { d: 'M0 -1.4L0.7 -0.35L0.25 -0.35L0.25 1.2L-0.25 1.2L-0.25 -0.35L-0.7 -0.35Z', color: ideaInk(50), fill: true },
  ],
  /** Positions scattered in a wide cloud burst around the top/sides of the note. */
  positions: [
    { x: 10, y: 3.0, scale: 0.85, rot: 0 },
    { x: 5.5, y: 3.8, scale: 0.9, rot: -12 },
    { x: 14.2, y: 3.2, scale: 0.8, rot: 10 },
    { x: 3, y: 7.4, scale: 0.85, rot: -8 },
    { x: 18.4, y: 4.4, scale: 0.85, rot: 15 },
    { x: 3, y: 11.5, scale: 0.75, rot: -5 },
    { x: 20.2, y: 8.0, scale: 0.85, rot: 8 },
    { x: 20.7, y: 12.1, scale: 0.75, rot: 15 },
  ],
  strokeWidth: 0.55,
} as const;
