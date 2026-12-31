/*
  What the buddy looks like in each mood, and the little performances it gives.

  The face is a few solid shapes (face.ts): two soft-block eyes that a lid can cut,
  bow or arch, a small mouth and, for checking, a magnifying glass. A mood is only a set of numbers for
  those shapes, so any mood morphs into any other on springs; no part ever pops in
  or out. Clips are hand-keyed timetables layered on top (a hop, a riffle of the pad,
  a pencil tick), each segment with its own bezier. Everything is in the 24-unit
  viewBox; angles are degrees; sx/sy are relative squash. How the paper itself
  folds is in origami.ts.
*/

import { EASE, type Key } from './motion';

export type Mood = 'clear' | 'checking' | 'curious' | 'surprised' | 'asleep' | 'error' | 'done';

export const MOODS: readonly Mood[] = ['clear', 'checking', 'curious', 'surprised', 'asleep', 'error', 'done'];

/** Every number the face and body are built from. */
export interface Look {
  // Eyes: centres, half-width (shared), half-height each, then per eye (l, r): how much the lid
  // covers, its slant (positive tilts the inner end down), its bow (positive sags), the cheek
  // pushing up (a happy arch) and the whole eye's tilt.
  elx: number; ely: number; erx: number; ery: number;
  ew: number; elh: number; erh: number;
  ltl: number; ltr: number;
  lsl: number; lsr: number;
  lbl: number; lbr: number;
  cl: number; cr: number;
  tl: number; tr: number;
  // Mouth: centre, half-width, bow (positive smiles), wave (an unsure squiggle),
  // the right corner's lift and how far it opens.
  mx: number; my: number; mw: number; mb: number; mwave: number; mt: number; mo: number;
  /** Magnifying glass on, 0 to 1: the checking prop. */
  magnifier: number;
  /** Thought doodles on, 0 to 1: playful icons burst during ideas. */
  ideas: number;
  /** The floating z's, 0 to 1. */
  zz: number;
  // Body at rest.
  rot: number; sy: number; by: number;
}

const BASE: Look = {
  elx: 9.3, ely: 11, erx: 14.7, ery: 11,
  ew: 1.4, elh: 2, erh: 2,
  ltl: 0, ltr: 0, lsl: 0, lsr: 0, lbl: 0, lbr: 0, cl: 0, cr: 0, tl: 0, tr: 0,
  mx: 12, my: 15.2, mw: 1.15, mb: 0.55, mwave: 0, mt: 0, mo: 0,
  magnifier: 0,
  ideas: 0,
  zz: 0,
  rot: -2, sy: 1, by: 0,
};

export const LOOKS: Record<Mood, Look> = {
  /** Content: tall soft eyes, a small smile. */
  clear: BASE,
  /** Focused: soft eyes looking down at the text with interest, a gentle concentrated mouth, magnifier in hand. */
  checking: {
    ...BASE,
    ew: 1.35, elh: 1.9, erh: 1.9, ely: 11.1, ery: 11.1,
    ltl: 0.08, ltr: 0.08,
    mx: 12, mw: 0.7, mb: 0.15, my: 15.3,
    magnifier: 1,
    rot: 1,
  },
  /** Ideas to share: both eyes wide and bright, a little cocked, an open grin, thought cloud bursting. */
  curious: {
    ...BASE,
    elh: 2.5, erh: 2.5, ely: 10.7, ery: 10.7, ew: 1.6,
    tl: 5, tr: -5,
    mx: 12.3, mw: 1.1, mb: 0.6, mo: 0.35, mt: -0.4,
    ideas: 1,
    rot: 3,
  },
  /** A mistake: round eyes pulled up in the middle and a small wobbly mouth, an "oops". */
  surprised: {
    ...BASE,
    ew: 1.55, elh: 2.15, erh: 2.15, ely: 11, ery: 11,
    ltl: 0.1, ltr: 0.1, lsl: -12, lsr: -12,
    my: 15.7, mw: 0.8, mb: -0.15, mwave: 0.3, mt: 0.3, mo: 0.15,
    rot: 2.5, sy: 0.99,
  },
  /** Paused: eyes shut into sleepy arcs. */
  asleep: {
    ...BASE,
    ew: 1.9, elh: 1.25, erh: 1.25, ely: 11.4, ery: 11.4,
    ltl: 0.2, ltr: 0.2, lbl: 1.32, lbr: 1.32,
    my: 15.6, mw: 0.8, mb: 0.12,
    zz: 1,
    rot: -1, sy: 0.98, by: 0.3,
  },
  /** Something broke: heavy lids sagging outward, a flat dull stare, a wide downturned mouth. */
  error: {
    ...BASE,
    elh: 1.7, erh: 1.7, ely: 11.6, ery: 11.6,
    ltl: 0.42, ltr: 0.42, lsl: -22, lsr: -22,
    my: 15.9, mw: 1.35, mb: -0.8, mwave: 0.25,
    rot: 3, sy: 0.97, by: 0.3,
  },
  /** Done: happy arches and a grin. */
  done: {
    ...BASE,
    ew: 1.7, elh: 1.2, erh: 1.2, ely: 11.2, ery: 11.2,
    cl: 1, cr: 1,
    my: 15.1, mw: 1.55, mb: 0.95, mo: 0.2,
    rot: -3,
  },
};

/**
 * Expressions a clip can blend in for a moment, whatever the mood: `joy` (happy
 * arches and a grin) and `think` (one eye lidded, one wide, mouth pushed aside).
 * A clip's `joy` or `think` track is the weight of the blend.
 */
export const OVERLAYS = {
  joy: {
    ew: 1.7, elh: 1.2, erh: 1.2, ely: 11.2, ery: 11.2,
    ltl: 0, ltr: 0, lsl: 0, lsr: 0, lbl: 0, lbr: 0, cl: 1, cr: 1, tl: 0, tr: 0,
    mx: 12, my: 15.1, mw: 1.55, mb: 0.95, mwave: 0, mt: 0, mo: 0.2,
  },
  think: {
    ew: 1.4, elh: 1.9, erh: 1.7, ely: 10.9, ery: 11.3,
    ltl: 0.1, ltr: 0.38, lsl: 0, lsr: 10, lbl: 0, lbr: 0, cl: 0, cr: 0, tl: -3, tr: 5,
    mx: 12.9, my: 15.3, mw: 0.8, mb: 0.05, mt: -0.4, mo: 0,
  },
} as const satisfies Record<string, Partial<Look>>;

/**
 * Offsets and weights a clip can drive. Gaze runs -1..1; `lid` narrows both eyes;
 * `bl`/`br` lift a brow (negative is up); `fan` spreads the sheets of the pad
 * behind it and `riffle` flicks the next sheet up; `pen` is how far the pencil has
 * written, `pena` whether the pencil is out and `ink` whether its mark shows;
 * `spark` runs the sparkles; `mo` opens the mouth.
 */
export type Channel =
  | 'x' | 'y' | 'rot' | 'sx' | 'sy' | 'gx' | 'gy' | 'lid' | 'bl' | 'br'
  | 'fan' | 'riffle' | 'joy' | 'think' | 'pen' | 'pena' | 'ink' | 'spark' | 'mo';

export const CHANNELS: readonly Channel[] = [
  'x', 'y', 'rot', 'sx', 'sy', 'gx', 'gy', 'lid', 'bl', 'br',
  'fan', 'riffle', 'joy', 'think', 'pen', 'pena', 'ink', 'spark', 'mo',
];

/** What the pencil writes in a clip. */
export type Mark = 'jot' | 'tick';

export interface Clip {
  dur: number;
  tracks: Partial<Record<Channel, readonly Key[]>>;
  mark?: Mark;
}

const { smooth: S, out: O, in: I } = EASE;

/**
 * The plane's loop: it is drawn back, then flies a circle nose first, slower over the top and faster out of the dive,
 * and coasts to where it started. It faces up and to the right at rest, so the circle is entered along that heading.
 */
const LOOP = (() => {
  const [from, to, radius, heading, back] = [0.2, 1.1, 2.7, -Math.PI / 6, 0.9];
  const steps = 20;
  const L = [0, 0, 1, 1] as const;
  const x: Key[] = [[0, 0, S], [from, -back * Math.cos(heading), L]];
  const y: Key[] = [[0, 0, S], [from, -back * Math.sin(heading), L]];
  const rot: Key[] = [[0, 0, S], [from, 5, L]];
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const phi = 2 * Math.PI * u + 0.45 * Math.sin(2 * Math.PI * u);
    const at = heading - phi;
    // It leaves from where it was drawn back to and comes out a little past its place.
    const along = -back + 1.7 * back * u * u;
    const next = i < steps ? L : S;
    const t = from + (to - from) * u;
    x.push([t, along * Math.cos(heading) - radius * (Math.sin(at) - Math.sin(heading)), next]);
    y.push([t, along * Math.sin(heading) + radius * (Math.cos(at) - Math.cos(heading)), next]);
    rot.push([t, 5 * (1 - u) - (phi * 180) / Math.PI, next]);
  }
  x.push([1.4, 0]);
  y.push([1.4, 0]);
  rot.push([1.4, -360]);
  return { x, y, rot };
})();

export const CLIPS = {
  // ---- Arriving in a mood
  startle: {
    dur: 1.05,
    tracks: {
      y: [[0, 0, I], [0.09, 0.35, O], [0.24, -2.8, O], [0.4, 0, I], [0.5, 0.25, O], [0.72, 0, S], [1.05, 0]],
      sy: [[0, 0, S], [0.09, -0.1, O], [0.24, 0.14, I], [0.4, -0.12, O], [0.52, 0.04, S], [0.75, -0.01, S], [1.05, 0]],
      sx: [[0, 0, S], [0.09, 0.07, O], [0.24, -0.07, I], [0.4, 0.09, O], [0.52, -0.02, S], [1.05, 0]],
      rot: [[0.4, 0, S], [0.5, 3, O], [0.6, -3, S], [0.7, 2, S], [0.8, -1, S], [0.95, 0]],
      fan: [[0.15, 0, S], [0.28, 1, O], [0.6, 0, S], [1.05, 0]],
      gx: [[0.45, 0, S], [0.55, -0.8, S], [0.7, 0.8, S], [0.85, 0]],
    },
  },
  perk: {
    dur: 0.75,
    tracks: {
      y: [[0, 0, I], [0.1, 0.25, O], [0.26, -1, O], [0.5, 0, S], [0.75, 0]],
      sy: [[0, 0, S], [0.1, -0.06, O], [0.26, 0.07, S], [0.5, -0.02, S], [0.75, 0]],
      sx: [[0, 0, S], [0.1, 0.04, O], [0.26, -0.04, S], [0.5, 0.01, S], [0.75, 0]],
      rot: [[0.2, 0, S], [0.4, -2.5, S], [0.75, 0]],
      bl: [[0.15, 0, S], [0.3, -0.5, S], [0.75, 0]],
      gx: [[0.15, 0, S], [0.35, 0.8, S], [0.6, 0.8, S], [0.75, 0]],
    },
  },
  relief: {
    dur: 1,
    tracks: {
      sy: [[0, 0, S], [0.22, -0.07, O], [0.5, 0.04, S], [1, 0]],
      sx: [[0, 0, S], [0.22, 0.04, O], [0.5, -0.02, S], [1, 0]],
      y: [[0, 0, S], [0.25, 0.4, O], [0.5, -0.5, O], [0.8, 0, S], [1, 0]],
      joy: [[0, 0, S], [0.3, 0.7, S], [0.7, 0.7, S], [1, 0]],
      rot: [[0, 0, S], [0.5, -1.5, S], [1, 0]],
    },
  },
  focus: {
    dur: 0.55,
    tracks: {
      y: [[0, 0, S], [0.2, 0.3, O], [0.55, 0]],
      sy: [[0, 0, S], [0.2, -0.04, O], [0.55, 0]],
      gy: [[0, 0, S], [0.25, 0.5, S], [0.55, 0]],
    },
  },
  /** Nods off: the head sinks twice, the corner tucks up like a blanket. */
  droop: {
    dur: 1.8,
    tracks: {
      y: [[0, 0, S], [0.5, 0.6, S], [0.75, 0.1, O], [1.2, 0.7, S], [1.8, 0]],
      rot: [[0, 0, S], [0.5, -2, S], [0.75, 0, O], [1.2, -2, S], [1.8, 0]],
      lid: [[0, 0, S], [0.5, 0, S], [0.7, -0.6, O], [0.9, 0, S], [1.8, 0]],
    },
  },
  wake: {
    dur: 1,
    tracks: {
      sy: [[0, 0, S], [0.22, 0.12, O], [0.5, -0.06, S], [1, 0]],
      sx: [[0, 0, S], [0.22, -0.07, O], [0.5, 0.04, S], [1, 0]],
      y: [[0, 0, S], [0.22, -0.6, O], [0.5, 0.2, S], [1, 0]],
      rot: [[0, 0, S], [0.3, 3, S], [0.55, -2, S], [0.8, 1, S], [1, 0]],
      fan: [[0, 0, S], [0.22, 0.8, O], [0.6, 0, S], [1, 0]],
      mo: [[0, 0, S], [0.15, 0.9, S], [0.45, 0.9, S], [0.7, 0]],
    },
  },
  /** Arrives: the sheet opens out of a fold (origami.ts) as it turns to face you. */
  unfold: {
    dur: 0.8,
    tracks: {
      rot: [[0, -6, O], [0.5, 1, S], [0.8, 0]],
      fan: [[0.3, 0, S], [0.5, 0.6, O], [0.8, 0]],
    },
  },
  /** Something broke: it sinks and sags. */
  slump: {
    dur: 1.2,
    tracks: {
      y: [[0, 0, S], [0.18, -0.4, O], [0.55, 0.7, S], [1.2, 0]],
      sy: [[0, 0, S], [0.18, 0.05, O], [0.55, -0.08, S], [1.2, 0]],
      sx: [[0, 0, S], [0.55, 0.05, S], [1.2, 0]],
      rot: [[0.3, 0, S], [0.6, 3, S], [0.85, 1.5, S], [1.2, 0]],
      gy: [[0.2, 0, S], [0.5, 0.8, S], [0.9, 0.8, S], [1.2, 0]],
    },
  },
  /** Done: the plane is drawn back, thrown, loops once and settles into its glide. */
  launch: { dur: 1.4, tracks: { ...LOOP, spark: [[0.6, 0, S], [1.4, 1]] } },

  // ---- Reactions
  nudge: {
    dur: 0.6,
    tracks: {
      y: [[0, 0, I], [0.1, 0.2, O], [0.24, -1.1, O], [0.42, 0, I], [0.6, 0]],
      sy: [[0, 0, S], [0.1, -0.05, O], [0.24, 0.05, S], [0.42, -0.04, O], [0.6, 0]],
      rot: [[0.2, 0, S], [0.3, 3, S], [0.42, -2.5, S], [0.6, 0]],
      fan: [[0.2, 0, S], [0.32, 0.7, O], [0.6, 0]],
      bl: [[0.1, 0, S], [0.25, -0.6, S], [0.6, 0]],
      br: [[0.1, 0, S], [0.25, -0.6, S], [0.6, 0]],
    },
  },
  hello: {
    dur: 0.55,
    tracks: {
      rot: [[0, 0, O], [0.15, -3.5, S], [0.35, 2, S], [0.55, 0]],
      y: [[0, 0, O], [0.15, -0.5, S], [0.55, 0]],
      sy: [[0, 0, O], [0.15, 0.04, S], [0.55, 0]],
      bl: [[0, 0, S], [0.15, -0.6, S], [0.55, 0]],
      br: [[0, 0, S], [0.15, -0.6, S], [0.55, 0]],
    },
  },
  /** One fewer to fix: the pencil ticks it off. */
  tick: {
    dur: 1.25,
    mark: 'tick',
    tracks: {
      pena: [[0, 0, O], [0.18, 1, S], [0.85, 1, I], [1.05, 0]],
      pen: [[0.15, 0, S], [0.7, 1]],
      ink: [[0.15, 1, S], [0.95, 1, S], [1.25, 0]],
      gx: [[0, 0, S], [0.2, -0.6, S], [0.8, -0.6, S], [1.1, 0]],
      gy: [[0, 0, S], [0.2, 0.8, S], [0.8, 0.8, S], [1.1, 0]],
      joy: [[0.65, 0, S], [0.8, 0.6, S], [1.1, 0]],
      y: [[0.65, 0, O], [0.75, -0.5, S], [0.95, 0]],
    },
  },
  /** Nothing left to fix: a happy hop and a few sparkles. */
  cheer: {
    dur: 1.75,
    tracks: {
      y: [[0, 0, I], [0.1, 0.4, O], [0.3, -2.2, O], [0.5, 0, I], [0.6, 0.3, O], [0.8, -0.6, O], [0.95, 0, S], [1.5, 0]],
      sy: [[0, 0, S], [0.1, -0.1, O], [0.3, 0.1, S], [0.5, -0.1, O], [0.62, 0.03, S], [0.95, 0, S], [1.5, 0]],
      sx: [[0, 0, S], [0.1, 0.06, O], [0.3, -0.05, S], [0.5, 0.07, O], [0.62, 0, S], [1.5, 0]],
      rot: [[0.25, 0, S], [0.4, 6, S], [0.6, -3, S], [0.8, 1.5, S], [1.1, 0]],
      joy: [[0, 0, S], [0.2, 1, S], [1.15, 1, S], [1.5, 0]],
      spark: [[0.15, 0, S], [1.3, 1]],
      fan: [[0.25, 0, S], [0.35, 1, O], [0.8, 0, S], [1.5, 0]],
    },
  },
  /** Hops out of the way of the text. */
  dodge: {
    dur: 0.45,
    tracks: {
      y: [[0, 0, O], [0.12, -1.2, O], [0.3, 0, I], [0.45, 0]],
      sy: [[0, 0, S], [0.12, 0.08, S], [0.3, -0.07, O], [0.45, 0]],
      sx: [[0, 0, S], [0.12, -0.05, S], [0.3, 0.06, O], [0.45, 0]],
      fan: [[0, 0, S], [0.15, 0.7, S], [0.45, 0]],
    },
  },

  // ---- Idle behaviours, drawn from a shuffled bag per mood
  lookAround: {
    dur: 2.6,
    tracks: {
      gx: [[0, 0, S], [0.35, -1, S], [1.2, -1, S], [1.55, 0.9, S], [2.2, 0.9, S], [2.6, 0]],
      gy: [[0, 0, S], [0.35, -0.2, S], [1.55, -0.1, S], [2.6, 0]],
      br: [[1.4, 0, S], [1.6, -0.5, S], [2.2, -0.5, S], [2.5, 0]],
    },
  },
  sway: {
    dur: 3,
    tracks: {
      rot: [[0, 0, S], [0.9, 1.6, S], [2.1, -1.4, S], [3, 0]],
      y: [[0, 0, S], [0.9, -0.15, S], [2.1, 0.1, S], [3, 0]],
      fan: [[0.6, 0, S], [1.2, 0.3, S], [1.8, 0, S], [2.4, 0.2, S], [3, 0]],
    },
  },
  hop: {
    dur: 0.9,
    tracks: {
      y: [[0, 0, I], [0.12, 0.3, O], [0.3, -1.2, O], [0.55, 0, I], [0.65, 0.2, O], [0.9, 0]],
      sy: [[0, 0, S], [0.12, -0.07, O], [0.3, 0.07, S], [0.55, -0.06, O], [0.9, 0]],
      sx: [[0, 0, S], [0.12, 0.04, O], [0.3, -0.04, S], [0.55, 0.04, O], [0.9, 0]],
      joy: [[0.1, 0, S], [0.3, 0.5, S], [0.7, 0]],
    },
  },
  /** The pad catches a breeze. */
  flutter: {
    dur: 1.6,
    tracks: {
      fan: [[0, 0, S], [0.25, 0.8, S], [0.5, 0.15, S], [0.75, 0.55, S], [1.05, 0, S], [1.6, 0]],
      gx: [[0.1, 0, S], [0.35, 0.8, S], [1.1, 0.8, S], [1.5, 0]],
      gy: [[0.1, 0, S], [0.35, 0.7, S], [1.1, 0.7, S], [1.5, 0]],
    },
  },
  wiggle: {
    dur: 1.4,
    tracks: {
      rot: [[0, 0, S], [0.25, 2.5, S], [0.55, -1.5, S], [0.85, 1.2, S], [1.4, 0]],
      br: [[0, 0, S], [0.25, -0.9, S], [0.5, 0, S], [0.7, -0.9, S], [0.95, 0]],
      gx: [[0, 0, S], [0.3, 0.7, S], [1, 0.7, S], [1.4, 0]],
    },
  },
  tilt: {
    dur: 3.2,
    tracks: {
      rot: [[0, 0, S], [1.2, 2.4, S], [2.2, 2.4, S], [3.2, 0]],
      gy: [[0, 0, S], [1, -0.4, S], [2.2, -0.4, S], [3.2, 0]],
      think: [[0.6, 0, S], [1.2, 0.5, S], [2.2, 0.5, S], [2.8, 0]],
    },
  },
  shiver: {
    dur: 0.5,
    tracks: {
      rot: [[0, 0, S], [0.08, 1.6, S], [0.16, -1.6, S], [0.24, 1.2, S], [0.32, -1, S], [0.4, 0.6, S], [0.5, 0]],
      gx: [[0, 0, S], [0.1, -0.5, S], [0.3, 0.5, S], [0.5, 0]],
      fan: [[0, 0, S], [0.1, 0.5, S], [0.2, 0, S], [0.3, 0.4, S], [0.5, 0]],
    },
  },
  flick: {
    dur: 1.8,
    tracks: {
      gx: [[0, 0, S], [0.3, -1, S], [0.9, -1, S], [1.1, 1, S], [1.6, 1, S], [1.8, 0]],
    },
  },
  snore: {
    dur: 4,
    tracks: { sy: [[0, 0, S], [2, 0.04, S], [4, 0]], mo: [[0, 0, S], [2, 0.5, S], [4, 0]] },
  },
  /** A long, sad breath out. */
  sigh: {
    dur: 2.2,
    tracks: {
      sy: [[0, 0, S], [0.7, 0.05, S], [1.5, -0.05, S], [2.2, 0]],
      y: [[0, 0, S], [0.7, -0.25, S], [1.5, 0.35, S], [2.2, 0]],
      gy: [[0.6, 0, S], [1.3, 0.7, S], [2.2, 0]],
    },
  },
  /** The plane rides a gust. */
  glide: {
    dur: 2.4,
    tracks: {
      y: [[0, 0, S], [0.8, -0.9, S], [1.6, 0.4, S], [2.4, 0]],
      x: [[0, 0, S], [0.8, 0.5, S], [1.6, -0.2, S], [2.4, 0]],
      rot: [[0, 0, S], [0.8, -4, S], [1.6, 2.5, S], [2.4, 0]],
    },
  },
  twitch: {
    dur: 0.6,
    tracks: {
      rot: [[0, 0, S], [0.1, 1, S], [0.2, -0.4, S], [0.35, 0]],
      x: [[0, 0, S], [0.1, 0.15, S], [0.35, 0]],
      fan: [[0.05, 0, S], [0.15, 0.6, O], [0.6, 0]],
    },
  },

  // ---- The checking routine: read, flip the page, jot a note, think
  /** Eyes sweep along a line of text and back. */
  scan: {
    dur: 2.2,
    tracks: {
      gx: [[0, -0.2, S], [0.3, -1, S], [0.5, -1, S], [1.3, 1, S], [1.5, 1, S], [2.2, -0.2]],
      gy: [[0, 0.5, S], [1.1, 0.6, S], [2.2, 0.5]],
      y: [[0, 0, S], [1.1, -0.12, S], [2.2, 0]],
    },
  },
  /** Thumbs through the pad: the next sheet flicks up and drops, three times. */
  flip: {
    dur: 1.35,
    tracks: {
      riffle: [
        [0, 0, S], [0.18, 1, O], [0.3, 0, I], [0.36, 0, S],
        [0.54, 0.85, O], [0.66, 0, I], [0.72, 0, S],
        [0.9, 0.7, O], [1.02, 0, I], [1.35, 0],
      ],
      gx: [[0, 0.5, S], [0.2, 0.9, S], [1.1, 0.9, S], [1.35, 0.5]],
      gy: [[0, 0.5, S], [0.2, 0.9, S], [1.1, 0.9, S], [1.35, 0.5]],
      y: [[0.3, 0, O], [0.33, 0.15, S], [0.45, 0], [0.66, 0, O], [0.69, 0.12, S], [0.8, 0], [1.02, 0, O], [1.05, 0.1, S], [1.15, 0]],
      rot: [[0, 0, S], [0.2, 1.5, S], [1.1, 1.5, S], [1.35, 0]],
    },
  },
  /** Jots a line in the bottom of the note. */
  jot: {
    dur: 1.7,
    mark: 'jot',
    tracks: {
      pena: [[0, 0, O], [0.2, 1, S], [1.3, 1, I], [1.5, 0]],
      pen: [[0.2, 0, S], [1.2, 1]],
      ink: [[0.2, 1, S], [1.35, 1, S], [1.7, 0]],
      gx: [[0, 0.5, S], [0.2, -0.7, S], [1.2, 0.2, S], [1.5, 0.3]],
      gy: [[0, 0.5, S], [0.2, 0.9, S], [1.2, 0.9, S], [1.5, 0.5]],
      rot: [[0, 0, S], [0.3, -1.5, S], [1.2, -1.5, S], [1.5, 0]],
    },
  },
  /** Looks up and thinks it over; the thought bubbles rise. */
  ponder: {
    dur: 2.4,
    tracks: {
      think: [[0, 0, S], [0.35, 1, S], [2, 1, S], [2.4, 0]],
      gx: [[0, 0.5, S], [0.4, 0.6, S], [2, 0.6, S], [2.4, 0.5]],
      gy: [[0, 0.5, S], [0.4, -0.9, S], [2, -0.9, S], [2.4, 0.5]],
      rot: [[0, 0, S], [0.5, 2, S], [2, 2, S], [2.4, 0]],
      bl: [[0.2, 0, S], [0.5, -0.2, S], [2, -0.2, S], [2.3, 0]],
    },
  },
} as const satisfies Record<string, Clip>;

export type ClipName = keyof typeof CLIPS;

/** What it does while idling in each mood. */
export const IDLE: Record<Mood, readonly ClipName[]> = {
  clear: ['lookAround', 'sway', 'hop', 'flutter'],
  checking: [],
  curious: ['wiggle', 'tilt', 'lookAround', 'flutter'],
  surprised: ['shiver', 'flick', 'shiver'],
  asleep: ['snore', 'twitch', 'snore'],
  error: ['sigh', 'shiver', 'sigh'],
  done: ['glide', 'glide', 'sway'],
};

/** The checking routine, round and round while a check runs. */
export const ROUTINE: readonly ClipName[] = ['scan', 'flip', 'scan', 'jot', 'ponder'];

/** The performance for arriving in a mood. */
export const ENTER: Record<Mood, ClipName> = {
  clear: 'relief',
  checking: 'focus',
  curious: 'perk',
  surprised: 'startle',
  asleep: 'droop',
  error: 'slump',
  done: 'launch',
};
