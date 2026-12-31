/*
  The buddy's face: a few solid shapes in the paper's ink, nothing else.

  Two eyes carry every feeling. An eye is a soft block (a rounded oblong) that a
  lid can lower, level or slanted, and that can shut into a sleeping arc or push up into a happy arch, both
  drawn as one brushed line. A small white glint keeps it alive and
  follows the gaze. A little mouth finishes it, and a magnifying glass comes out for checking. One visual language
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
  /** How far the eye has shut into a sleeping arc, 0 to 1: a brushed line that sags in the middle. */
  bow: number;
  /** How far the cheek has pushed up from below, 0 to 1: a brushed line that arches, a happy eye. */
  cheek: number;
  /** Tilt of the whole eye in degrees. */
  tilt: number;
}

const N = 16;
/** Squareness of the eye's block: 2 is an ellipse, higher is more of a rounded block. */
const SQUARE = 2.6;
/** A shut or happy eye: how deep its arc is for its half-width, and half the thickness of its line in the middle. */
const ARC = { deep: 0.8, thick: 0.36 };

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

/** The eye's own half-width and half-height in a blink: shut, it squashes flat and spreads a little. */
function squashed(e: Eye, blink: number): [w: number, h: number] {
  return [Math.max(e.w * (1 + 0.08 * blink), 0.05), Math.max(e.h * clamp(1 - 0.9 * blink, 0.08, 1.3), 0.05)];
}

/**
 * The top and bottom of the eye at `u`, -1 to 1 across it. The lid does not cut the block: it lowers the top and the
 * block is drawn again, corners and all, in the opening that is left, so a half shut eye is as soft as an open one.
 * Shut (`bow`) or happy (`cheek`), the opening closes on an arc that is fullest in the middle and thins to its ends.
 */
function edges(e: Eye, side: -1 | 1, blink: number, u: number): [top: number, bottom: number] {
  const [w, h] = squashed(e, blink);
  const slant = Math.tan((e.slant * Math.PI) / 180);
  const round = 1 - u * u;
  const lid = Math.min(-h + 2 * h * e.lid - side * u * w * slant, h);
  // In a blink the lids meet below the middle, on a line that sags.
  const low = e.h * clamp(blink, 0, 1) * (0.08 + 0.22 * round);
  const [shut, happy] = [clamp(e.bow, 0, 1), clamp(e.cheek, 0, 1)];
  const arc = w * ARC.deep * (round ** 0.8 - 0.5) * (shut >= happy ? 1 : -1);
  const closed = Math.max(shut, happy);
  const middle = lerp((lid + h) / 2 + low, arc, closed);
  const half = lerp(((h - lid) / 2) * (1 - Math.abs(u) ** SQUARE) ** (1 / SQUARE), ARC.thick * round ** 0.7, closed);
  return [middle - half, middle + half];
}

/**
 * The eye's outline around its own centre, as a closed path of smooth curves. `side`
 * is -1 for the left eye and 1 for the right, so a slant turns the same way on both
 * ("inner end down"). `blink` shuts it, 0 to 1; a little below 0 it is wide open.
 */
export function eyePath(e: Eye, side: -1 | 1, blink = 0) {
  const [w] = squashed(e, blink);
  const top: Pt[] = [];
  const bottom: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    // Denser towards the ends, where the outline turns fastest.
    const u = -Math.cos((i / N) * Math.PI);
    const [t, b] = edges(e, side, blink, u);
    top.push([u * w, t]);
    bottom.push([u * w, b]);
  }
  const c = Math.cos((e.tilt * Math.PI) / 180);
  const s = Math.sin((e.tilt * Math.PI) / 180);
  const turn = (q: Pt): Pt => [q[0] * c - q[1] * s, q[0] * s + q[1] * c];
  const upper = top.map(turn);
  const lower = bottom.reverse().map(turn);
  return `M${n(upper[0]![0])} ${n(upper[0]![1])}${through(upper)}L${n(lower[0]![0])} ${n(lower[0]![1])}${through(lower)}Z`;
}

/** The smallest glint worth drawing: below this it is a speck. */
const SPECK = 0.2;

/**
 * The glint's place in the eye (from the eye's centre) and its radius: up and to the left in both eyes, as one light
 * would leave it, drifting with the gaze. It is a highlight in the eye, so it is kept wholly on the part of the eye
 * that shows: under a lowered lid it slides down and shrinks to fit, always white, and it is gone before it is a
 * speck. A glint half on the lid reads as a pale dot on the buddy's cheek, and a faded one as a dead eye.
 */
export function glint(e: Eye, side: -1 | 1, gx: number, gy: number, blink = 0) {
  const [w, h] = squashed(e, blink);
  const full = clamp(Math.min(e.w, e.h) * 0.34, 0.3, 0.7);
  const reach = Math.max(w * 0.88 - full, 0);
  const x = clamp(-w * 0.28 + gx * w * 0.3, -reach, reach);
  // The eye's opening where the glint sits, taken at its two sides as well as its middle: a slanted lid is lower at one.
  const spans = [x - full, x, x + full].map((q) => edges(e, side, blink, clamp(q / w, -1, 1)));
  const top = Math.max(...spans.map((q) => q[0]));
  const bottom = Math.min(...spans.map((q) => q[1]));
  // Room for the whole dot and a little ink round it.
  const r = clamp((bottom - top) / 2 / 1.2, 0, full);
  const y = clamp(-h * 0.36 + gy * h * 0.24, top + r * 1.2, Math.max(bottom - r * 1.2, top + r * 1.2));
  const awake = 1 - Math.max(clamp(e.bow, 0, 1), clamp(e.cheek, 0, 1));
  // The eye can be tilted as a whole; the glint turns with it.
  const [c, s] = [Math.cos((e.tilt * Math.PI) / 180), Math.sin((e.tilt * Math.PI) / 180)];
  return {
    x: x * c - y * s,
    y: x * s + y * c,
    r,
    opacity: r < SPECK || awake < 0.5 ? 0 : 1,
  };
}

/** Half the thickness a closed mouth has in the middle, before its outline: it thins to the corners like a brushed line. */
const LIP = 0.3;

/**
 * The mouth as one closed shape: corners `w` either side (the right one raised by
 * `-tilt`), bowed by `bow` (positive smiles), rippled by `wave` and opened by
 * `open`. Closed, the lips run together into a line that thins to its corners; open, the lower lip rounds out.
 */
export function mouthPath(w: number, bow: number, wave: number, tilt: number, open: number) {
  w = Math.max(w, 0.05);
  // A small mouth has a finer line, or it closes up into a dot.
  const lip = LIP * clamp(w / 1.3, 0.4, 1);
  const ly = -tilt / 2;
  const ry = tilt / 2;
  const at = (f: number) => lerp(ly, ry, f);
  const k = 4 / 3;
  const up = (bow - open * 0.9 - lip) * k;
  const lo = (bow + open * 0.9 + lip) * k;
  const x = w / 3;
  const jaw = w * lerp(1 / 3, 0.72, open);
  return (
    `M${n(-w)} ${n(ly)}` +
    `C${n(-x)} ${n(at(1 / 3) + up + wave)} ${n(x)} ${n(at(2 / 3) + up - wave)} ${n(w)} ${n(ry)}` +
    `C${n(jaw)} ${n(at(2 / 3) + lo - wave)} ${n(-jaw)} ${n(at(1 / 3) + lo + wave)} ${n(-w)} ${n(ly)}Z`
  );
}

/**
 * The magnifying glass it checks with: held up to one eye by the folded corner, which has the handle, so the eye looks
 * out of it, bigger. The shapes are drawn round that eye's resting place.
 */
export const MAGNIFIER = {
  /** Which eye it is held to: 1 is the right one. */
  eye: 1,
  /** The lens: centre, radius, stroke width. */
  lens: { x: 14.7, y: 11.1, r: 3.1, width: 0.62 },
  /** The handle, from the rim down to the folded corner. */
  handle: 'M17 13.5L18.9 15.8',
  handleWidth: 1.15,
  /** The light on the glass. */
  shine: 'M12.6 10.4Q13 9.2 14.1 8.8',
} as const;

/**
 * What an idea looks like: a few paper cut-outs in the pad's colours that pop up over the note, a light bulb in the
 * middle. They are outlined in ink, so they read on any page in either theme.
 */
export const THOUGHT_DOODLES = {
  /** Each cut-out, and where it floats. */
  doodles: [
    {
      // A light bulb: glass, then its cap.
      d: 'M-0.62 0.75C-0.62 0.2 -1.45 -0.1 -1.45 -1.05A1.45 1.45 0 0 1 1.45 -1.05C1.45 -0.1 0.62 0.2 0.62 0.75ZM-0.5 1.25H0.5',
      color: 'var(--gf-sticky)', x: 12.6, y: 1.5, scale: 1.12, rot: 4,
    },
    {
      // A four-pointed star.
      d: 'M0 -1.6Q0.22 -0.22 1.6 0Q0.22 0.22 0 1.6Q-0.22 0.22 -1.6 0Q-0.22 -0.22 0 -1.6Z',
      color: 'var(--gf-sticky-pad-a)', x: 6.1, y: 2.3, scale: 0.92, rot: -10,
    },
    {
      // A speech bubble.
      d: 'M-0.75 -1.15H0.75Q1.5 -1.15 1.5 -0.4V0Q1.5 0.75 0.75 0.75H0.1L-0.75 1.5V0.75Q-1.5 0.75 -1.5 0V-0.4Q-1.5 -1.15 -0.75 -1.15Z',
      color: 'var(--gf-sticky-pad-b)', x: 19.2, y: 2.6, scale: 0.92, rot: 8,
    },
    {
      // A small star, further out.
      d: 'M0 -1.6Q0.22 -0.22 1.6 0Q0.22 0.22 0 1.6Q-0.22 0.22 -1.6 0Q-0.22 -0.22 0 -1.6Z',
      color: 'var(--gf-sticky-blush)', x: 22.2, y: 7.6, scale: 0.6, rot: 12,
    },
  ],
  strokeWidth: 0.34,
} as const;
