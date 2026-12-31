/*
  The buddy's drawing: `describe(pose, size)` turns a Pose from character.ts into the
  attributes of the SVG parts Buddy.tsx mounts (the folded paper, the face and its
  props). `scene` lays the face and props out as numbers and matrices; `toAttrs`
  writes a scene as the `part:attr` strings the runner and still.ts put in the DOM.
  Pure: nothing here keeps state or touches the DOM.
*/

import type { Mark } from './clips';
import type { Pose } from './character';
import { eyePath, glint, mouthPath, MAGNIFIER, THOUGHT_DOODLES, type Eye } from './face';
import { n2 as n, n3, n4 } from './format';
import { doubleArea } from './mat';
import { clamp, EASE, ease, lerp } from './motion';
import { build, cutsIn, bendsIn, poseDef, render, rimOf, SHEET, type Folded, type Piece, type PoseName } from './origami';

/** The smallest buddy, in pixels, that holds up its magnifier. */
export const MAGNIFIER_MIN = 24;

/** The note as a flat square, for anything that draws it without folding (the toolbar icon). */
export const SQUARE = `M${SHEET.x} ${SHEET.y}h${SHEET.size}v${SHEET.size}h${-SHEET.size}z`;

/** One z, drawn around its own centre. */
export const Z_PATH = 'M-.95 -1.05h1.9l-1.9 2.1h1.9';

/** A four-pointed sparkle around its own centre. */
export const SPARK_PATH = 'M0 -1.6Q.25 -.25 1.6 0Q.25 .25 0 1.6Q-.25 .25 -1.6 0Q-.25 -.25 0 -1.6Z';

/** The pencil, lying along +x with its point at the origin. */
export const PENCIL = {
  body: 'M1.7 -.62H6.4V.62H1.7Z',
  wood: 'M0 0L1.7 -.62V.62Z',
  lead: 'M0 0L.62 -.23V.23Z',
  cap: 'M6.4 -.62H7.3A.5 .62 0 0 1 7.3 .62H6.4Z',
} as const;

/** The marks the pencil makes, as points along the stroke. */
const MARKS: Record<Mark, readonly (readonly [number, number])[]> = {
  // A cursive scribble low on the note: at the foot of the sheet.
  jot: Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const a = Math.PI * 2 * 4 * t;
    return [5.7 + 4.2 * t - 0.3 * Math.sin(a), 16.9 - 0.6 * (1 - Math.cos(a)) / 2] as const;
  }),
  tick: [[5.6, 15.9], [6.2, 16.5], [6.7, 17.1], [7.6, 16.1], [8.5, 15.1], [9.3, 14.3]],
};

export const markPath = (m: Mark) => MARKS[m].map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');

/** The point `t` of the way along a mark, by length. */
function along(m: Mark, t: number): [number, number] {
  const pts = MARKS[m];
  let total = 0;
  const lens = pts.slice(1).map(([x, y], i) => {
    const d = Math.hypot(x - pts[i]![0], y - pts[i]![1]);
    total += d;
    return d;
  });
  let left = clamp(t, 0, 1) * total;
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i]! || i === lens.length - 1) {
      const f = lens[i] ? clamp(left / lens[i]!, 0, 1) : 0;
      return [lerp(pts[i]![0], pts[i + 1]![0], f), lerp(pts[i]![1], pts[i + 1]![1], f)];
    }
    left -= lens[i]!;
  }
  return [pts[0]![0], pts[0]![1]];
}

/** Where the sparkles burst from, their size, when each one goes off and its colour: scraps of the pad's papers. */
export const SPARKS = [
  { x: 2.1, y: 5.4, s: 1.05, at: 0, color: 'var(--gf-sticky-back)' },
  { x: 22, y: 9.8, s: 0.85, at: 0.15, color: 'var(--gf-sticky-pad-a)' },
  { x: 2.3, y: 16, s: 0.75, at: 0.32, color: 'var(--gf-sticky-pad-b)' },
  { x: 21.4, y: 2.4, s: 1.15, at: 0.45, color: 'var(--gf-sticky-blush)' },
] as const;

/** The thought bubbles, smallest first, rising off the top-right corner. */
const THOUGHTS = [
  { x: 18.6, y: 4.6, r: 0.55 },
  { x: 20.3, y: 2.7, r: 0.8 },
  { x: 22.3, y: 1.3, r: 1 },
] as const;

/** Part and attribute to value, e.g. `eyeL:d`. The Buddy component maps these onto its SVG. */
export type Frame = Record<string, string>;

/** The paper's face and back colours; components.css darkens the face in dark mode through --gf-buddy-paper. */
export const PAPER = 'var(--gf-buddy-paper, var(--gf-sticky))';
export const BACK = 'var(--gf-sticky-back)';
/** The contrasting face a folded model shows where the paper turns over, so its layers read apart. */
export const FLIP = 'var(--gf-sticky-flip, var(--gf-sticky-back))';

/** The back of a fold that keeps the face: the note's own back, thin enough for the light to come through. */
const UNDER = `color-mix(in srgb, ${BACK} 55%, ${PAPER})`;

/**
 * A facet's fill, lit: brighter towards white as it turns to the light, darker as it turns away. The mix moves a
 * tenth of a percent at a time, far below what the eye can tell apart, so a slow turn is a slide of tone and never a
 * run of bands.
 */
export function shade(base: string, light: number) {
  const share = Math.round((light > 0 ? light * 32 : -light * 40) * 10) / 10;
  if (share <= 0) return base;
  return `color-mix(in srgb, ${base} ${Math.round((100 - share) * 10) / 10}%, ${light > 0 ? '#fff' : '#000'})`;
}

type Warp = (x: number, y: number) => [number, number];

/**
 * A soft bend of the sheet on screen, as one smooth map of the plane:
 * - bow: the middle sags
 * - curl: the top-right corner lifts and rolls in
 * - sag: the right edge hangs
 * Null when nothing flexes.
 */
function softWarp({ bow, curl, sag }: Pose['flex']): Warp | null {
  if (Math.abs(bow) + Math.abs(curl) + Math.abs(sag) < 0.004) return null;
  return (x, y) => {
    const u = (x - 12) / 8.5;
    const v = (y - 12) / 8.5;
    const trCorner = clamp((u - v - 0.35) / 1.65, 0, 1);
    const edge = clamp((u + 1) / 2, 0, 1);
    const wx = x - curl * 2.6 * trCorner * trCorner - sag * 0.5 * edge * edge;
    const wy = y + bow * 1.1 * (1 - u * u) * (0.5 + 0.5 * v) + curl * 1.5 * trCorner * trCorner + sag * 2.6 * edge * edge;
    return [wx, wy];
  };
}

/** Bend a drawn facet: its edges are cut into short runs so they curve with the paper, and what is printed on it follows the paper's local stretch and turn. */
function bendPiece(piece: Piece, warp: Warp): Piece {
  const pts: [number, number][] = [];
  const runs = 8;
  for (const [i, a] of piece.points.entries()) {
    const b = piece.points[(i + 1) % piece.points.length]!;
    for (let k = 0; k < runs; k++) pts.push(warp(lerp(a[0], b[0], k / runs), lerp(a[1], b[1], k / runs)));
  }
  const [cx, cy] = piece.points.reduce<[number, number]>((c, q) => [c[0] + q[0] / piece.points.length, c[1] + q[1] / piece.points.length], [0, 0]);
  // What is printed on the facet is moved by the warp's local map at its centre: shift, turn and stretch.
  const h = 0.5;
  const [ox, oy] = warp(cx, cy);
  const [ax, ay] = warp(cx + h, cy);
  const [bx, by] = warp(cx, cy + h);
  const j = [(ax - ox) / h, (ay - oy) / h, (bx - ox) / h, (by - oy) / h] as const;
  const [a0, b0, c0, d0, e0, f0] = piece.m;
  const m: Piece['m'] = [
    j[0] * a0 + j[2] * b0,
    j[1] * a0 + j[3] * b0,
    j[0] * c0 + j[2] * d0,
    j[1] * c0 + j[3] * d0,
    j[0] * (e0 - cx) + j[2] * (f0 - cy) + ox,
    j[1] * (e0 - cx) + j[3] * (f0 - cy) + oy,
  ];
  // A bridge across a hinge bends with the paper too, so it still meets the edges it joins.
  const bridges = piece.bridges?.map((st) =>
    st.flatMap((a, i) => {
      const c = st[(i + 1) % st.length]!;
      return Array.from({ length: runs }, (_, k) => warp(lerp(a[0], c[0], k / runs), lerp(a[1], c[1], k / runs)));
    }),
  );
  // Each edge became `runs` short ones, which share its seam.
  return { ...piece, points: pts, m, ...(bridges ? { bridges } : {}), ...(piece.seams ? { seams: piece.seams.flatMap((s) => Array<number>(runs).fill(s)) } : {}) };
}

/**
 * A creased sculpture edge: one solid colour, a darker tone of the paper's back. Opaque on purpose: a translucent
 * crease doubles up wherever two panels both draw their shared edge or two strokes overlap at a corner, which reads
 * as blotches. One colour for every panel also keeps a crease even where the lit shade of its neighbours steps.
 * A folded crease stays visible after its hinge settles flat, because it is a line of paper, not a faint overlay.
 */
export const CREASE = `color-mix(in srgb, ${BACK} 68%, #000)`;
const CREASE_WIDTH = 0.1;
/** A crease this strong (of 1) is drawn as a full line; a weaker one is still forming and is drawn thinner. */
const CREASE_FULL = 0.98;
/** Below this a crease is not there yet: the cut is closed in the panel's own colour. */
const CREASE_NONE = 0.02;
/**
 * Only the edges that show, joined into one stroke wherever edges run on from each other, so a corner is one clean
 * join, not two overlapping caps. A hidden edge leaves a gap; a loop that shows every edge is closed.
 */
export function seamsOf(pts: readonly (readonly [number, number])[], shown: readonly boolean[]): string {
  const k = pts.length;
  const at = (i: number) => `${n4(pts[i % k]![0])} ${n4(pts[i % k]![1])}`;
  if (shown.length >= k && shown.slice(0, k).every(Boolean)) return pts.map((_, i) => `${i ? 'L' : 'M'}${at(i)}`).join('') + 'Z';
  // Start at the first hidden edge's end, so no run is split by the loop's seam.
  const first = shown.findIndex((on) => !on);
  let d = '';
  let open = false;
  for (let j = 1; j <= k; j++) {
    const e = (first + j) % k;
    if (shown[e]) {
      d += open ? `L${at(e + 1)}` : `M${at(e)}L${at(e + 1)}`;
      open = true;
    } else open = false;
  }
  return d;
}
/**
 * The edges that do not show, as strokes in the panel's own colour: they close the hairline that antialiasing leaves
 * between two flat neighbours. Each stroke stops short of an end that meets a shown edge. A full-width stroke there
 * would paint a pale bar across a crease another panel drew earlier, and the line would read as broken.
 */
export function cutsOf(pts: readonly (readonly [number, number])[], shown: readonly boolean[], width: number): string {
  const k = pts.length;
  let d = '';
  for (let e = 0; e < k; e++) {
    if (shown[e]) continue;
    const a = pts[e]!;
    const b = pts[(e + 1) % k]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const trim = width / 2;
    const [ta, tb] = [shown[(e + k - 1) % k] ? trim : 0, shown[(e + 1) % k] ? trim : 0];
    if (len <= ta + tb + 1e-6) continue;
    const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    d += `M${n4(a[0] + ux * ta)} ${n4(a[1] + uy * ta)}L${n4(b[0] - ux * tb)} ${n4(b[1] - uy * tb)}`;
  }
  return d;
}
const pathOf = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n4(x)} ${n4(y)}`).join('') + 'Z';
/** A line from `a` to `b` as a filled strip `width` wide: a stroke whose width can differ from its neighbours' in one path. */
function stripOf(a: readonly [number, number], b: readonly [number, number], width: number): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-6 || width <= 0) return '';
  const [ox, oy] = [(-(b[1] - a[1]) / len) * (width / 2), ((b[0] - a[0]) / len) * (width / 2)];
  return `M${n3(a[0] + ox)} ${n3(a[1] + oy)}L${n3(b[0] + ox)} ${n3(b[1] + oy)}L${n3(b[0] - ox)} ${n3(b[1] - oy)}L${n3(a[0] - ox)} ${n3(a[1] - oy)}Z`;
}
/**
 * The creases still forming, each as a strip as wide as it is strong: a crease grows from nothing with its own fold,
 * so it never appears all at once. Full creases are left to `seamsOf`, which joins them cleanly at corners.
 */
export function formingOf(pts: readonly (readonly [number, number])[], seams: readonly number[], width: number): string {
  let d = '';
  for (const [e, a] of pts.entries()) {
    const s = seams[e] ?? 0;
    if (s > CREASE_NONE && s < CREASE_FULL) d += stripOf(a, pts[(e + 1) % pts.length]!, s * width);
  }
  return d;
}

/** How far a panel lies over a neighbour it is not creased from. */
const LAP = 0.06;
/**
 * A flap along each of the panel's edges, as far out as `reach` says, wound as `outlineOf` winds the panel, so together
 * they are a union. Each is cut back where it starts and stops: a square end would stick out past the paper's rim where
 * the next strip of a curl sets off at another angle. (A bowed panel's edge is several points long; it is one flap.)
 */
function lapsOf(pts: readonly (readonly [number, number])[], reach: readonly number[]): string {
  let d = '';
  const k = pts.length;
  const wind = doubleArea(pts) < 0 ? -1 : 1;
  for (const [e, a] of pts.entries()) {
    const r = reach[e]!;
    if (!(r > 0.001)) continue;
    const b = pts[(e + 1) % pts.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const [ox, oy] = [uy * r * wind, -ux * r * wind];
    const back = Math.min(r * 1.5, len / 2);
    const [from, to] = [reach[(e + k - 1) % k]! > 0.001 ? 0 : back, reach[(e + 1) % k]! > 0.001 ? 0 : back];
    const flap = [a, [a[0] + ox + ux * from, a[1] + oy + uy * from], [b[0] + ox - ux * to, b[1] + oy - uy * to], b] as const;
    d += pathOf(doubleArea(flap) < 0 ? flap.slice().reverse() : flap);
  }
  return d;
}

type Pts = readonly (readonly [number, number])[];
/** A panel and its hinge strips as one path, every loop wound the same way so that joined together they are a union, not a knot. */
const outlineOf = (piece: Pick<Piece, 'points' | 'bridges'>, dx = 0, dy = 0) =>
  [piece.points, ...(piece.bridges ?? [])]
    .map((loop) => {
      const moved = loop.map(([x, y]) => [x + dx, y + dy] as const);
      return pathOf(doubleArea(loop) < 0 ? moved.slice().reverse() : moved);
    })
    .join('');

/** Opacity of a fully formed cast shadow, blurred inside the receiving panel. */
const CAST_OPACITY = 0.18;
/** A ridge pressed through from the layer beneath: how wide at full strength, and how dark. */
export const RIDGE = { width: 0.09, opacity: 0.15 };

/** How much smaller a sheet of the pad is drawn once it is squared up under the note, so that its own outline is under the note too. */
const PAD_INSET = 0.04;
/** The pad's sheets behind the note, nearest first: resting angle and offset, and how far each fans. */
const SHEETS = [
  { a: 1.4, d: 0.3, fan: 9, flick: 16 },
  { a: 2.8, d: 0.55, fan: 18, flick: 0 },
] as const;

/** The note's own outline: a soft, translucent line half on the paper and half off it. Buddy.tsx and still.ts draw the flat note's with the same two numbers. */
export const HALO = { stroke: 'rgb(0 0 0 / 0.1)', width: 0.26 };
/**
 * Lines are drawn at the width that reads at the sizes the product shows. Past that they thin out, slower than the
 * buddy grows, so a large buddy is a finer drawing of the same paper and not a small one under a magnifying glass.
 */
export const lineScale = (size: number) => Math.min(1, Math.pow(96 / Math.max(1, size), 0.6));
/** The outline of each panel of a fold that keeps its face, once it is folded: a little darker, so a flap reads against the sheet under it. */
const PANEL_LINE = 0.14;

/**
 * The sheet's own edge as one closed path through the panels as they are drawn now. While a cut sheet lies flat it is
 * outlined with this, exactly as the note is, and the line gives way to each model's own as its first fold forms.
 */
function rimPath(folded: Folded, pieces: readonly Piece[]): string {
  const by = new Map(pieces.map((q) => [q.facet, q]));
  let d = '';
  for (const { facet, edge, back } of rimOf(folded)) {
    const piece = by.get(facet);
    if (!piece) continue;
    // A bent panel has each of its edges cut into short runs.
    const runs = piece.points.length / folded.facets[facet]!.poly.length;
    const k = piece.points.length;
    const run = Array.from({ length: runs + 1 }, (_, i) => piece.points[(edge * runs + i) % k]!);
    for (const [x, y] of back ? run.reverse() : run) d += `${d ? 'L' : 'M'}${n(x)} ${n(y)}`;
  }
  return d ? `${d}Z` : '';
}

const eyeOf = (p: Pose, side: -1 | 1): Eye =>
  side < 0
    ? { x: p.elx, y: p.ely, w: p.ew, h: p.elh, lid: clamp(p.ltl, 0, 1), slant: p.lsl, bow: p.lbl, cheek: clamp(p.cl, 0, 1), tilt: p.tl }
    : { x: p.erx, y: p.ery, w: p.ew, h: p.erh, lid: clamp(p.ltr, 0, 1), slant: p.lsr, bow: p.lbr, cheek: clamp(p.cr, 0, 1), tilt: p.tr };

/** At corner size, keep three long, visible hinges. The paper fills describe the smaller panels. */
function compactSeams(pieces: readonly Piece[]) {
  const rows = pieces.map(piece => (piece.seams ?? []).map(() => 0));
  const edges = pieces.flatMap((piece, panel) => (piece.seams ?? []).flatMap((strength, index) => {
    if (strength <= CREASE_NONE) return [];
    const a = piece.points[index]!;
    const b = piece.points[(index + 1) % piece.points.length]!;
    const x = (a[0] + b[0]) / 2;
    const y = (a[1] + b[1]) / 2;
    if (pieces.slice(panel + 1).some(front => contains(front.points, x, y))) return [];
    return [{ panel, index, strength, length: strength * Math.hypot(b[0] - a[0], b[1] - a[1]) }];
  }));
  edges.sort((a, b) => b.length - a.length);
  for (const e of edges.slice(0, 3)) rows[e.panel]![e.index] = e.strength;
  return rows;
}

function contains(points: Piece['points'], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!, b = points[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** One panel of the paper as drawn, back to front: one `s<i>` slot of the parts Buddy.tsx mounts. */
export interface PaperSlot {
  /** The panel and the bridges across its hinges (`p`), in `style`. */
  d: string;
  style: string;
  /** The shadows other panels throw on it, clipped to its `outline` (`h`, `k`, `ha`); null when none falls. */
  cast: { outline: string; wide: string; opacity: number } | null;
  /** The edges of the layers beneath it, pressed through (`r`). */
  ridges: string;
  /** Its uncreased cuts, closed in its own colour (`q`). */
  cuts: { d: string; width: number; style: string };
  /** Its creases as they form (`w`), and the ones fully made (`e`). */
  forming: { d: string; style: string };
  seams: { d: string; width: number; style: string };
  /** The face printed on it (`f`, `c`): its opacity, the panel it is clipped to and the map from the flat sheet. */
  print: { opacity: number; clip: string; m: Piece['m'] } | null;
}

/** The folded paper of one frame. */
export interface Paper {
  /** A folded model's whole outline, stroked under its panels. */
  silhouette: { d: string; opacity: number; width: number } | null;
  slots: PaperSlot[];
  /** The note's soft outline round a sheet that is cut but still (nearly) flat. */
  rim: { d: string; opacity: number } | null;
  /** The model's own blurred shadow on the page: its outline, and where the light throws it. */
  ground: { d: string; opacity: number; t: Transform } | null;
}

interface PaperDrawing {
  size: number;
  paper: Paper;
  /** At corner size, a sculpture is scaled up to fill the corner as it folds. */
  fit: Transform;
}
interface Geometry {
  folded: Folded;
  depth: boolean;
  amount: number;
  turn: number;
  flap: number;
  angles: number[];
  pieces: Piece[];
  drawing?: PaperDrawing;
}
const geometry = new WeakMap<Pose, Geometry>();

function drawPaper(p: Pose, size: number): PaperDrawing {
  // The paper: each slot draws one facet, back to front, with the face printed on it.
  const folded = build(p.paper.name);
  const rigid = !!folded.def.faceless;
  const depth = size >= 56;
  const { angles, amount, flap = 0 } = p.paper;
  const { turn } = p;
  let memo = geometry.get(p);
  if (!memo || memo.folded !== folded || memo.depth !== depth || memo.amount !== amount || memo.turn !== turn || memo.flap !== flap ||
      memo.angles.length !== angles.length || angles.some((angle, i) => angle !== memo!.angles[i])) {
    memo = { folded, depth, amount, turn, flap, angles: [...angles], pieces: render(folded, angles, amount, depth, turn, flap) };
    geometry.set(p, memo);
  }
  if (rigid && memo.drawing?.size === size) return memo.drawing;
  let fit: Transform = [];
  const warp = rigid ? null : softWarp(p.flex);
  const pieces = warp ? memo.pieces.map(piece => bendPiece(piece, warp)) : memo.pieces;
  // Flat, the sheet's cuts stay invisible: it is one square of paper, outlined as the note is. Everything that tells
  // folded paper from the note (creases, the darker outline, shadows) grows from nothing with the folds themselves;
  // nothing is switched on, so recutting the sheet from one model to another changes no pixel.
  const many = pieces.length > 1;
  const ink = many ? clamp(Math.max(0, ...pieces.map((q) => q.ink ?? 0)), 0, 1) : 0;
  const folding = many ? clamp(p.paper.amount / 0.08, 0, 1) : 0;
  // How far the model's own lines have taken over from the note's outline: with the first crease of a model drawn in
  // creases, with the fold itself for one that keeps its face.
  const crisp = many ? (rigid ? ink : folding) : 0;
  const compact = rigid && size < 40;
  const seamsByPanel = compact ? compactSeams(pieces) : null;
  const fine = lineScale(size);
  const edgeWidth = compact ? 24 / Math.max(1, size) : CREASE_WIDTH * fine;
  // A stroke has to be a pixel wide to hide the hairline between two antialiased edges, however thin the creases are.
  const cutWidth = Math.max(CREASE_WIDTH * fine, 24 / Math.max(1, size));
  let silhouette: Paper['silhouette'] = null;
  if (rigid && many && ink > 0) {
    silhouette = { d: pieces.map(piece => outlineOf(piece)).join(''), opacity: ink, width: compact ? edgeWidth * 2 : HALO.width * 2 * fine };
    if (compact) {
      const points = pieces.flatMap(piece => piece.points);
      const xs = points.map(q => q[0]), ys = points.map(q => q[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const w = clamp(p.paper.amount, 0, 1);
      const k = lerp(1, 20 / Math.max(1, maxX - minX, maxY - minY), w);
      fit = [['translate', 12, 12], ['scale', k], ['translate', -lerp(12, (maxX + minX) / 2, w), -lerp(12, (maxY + minY) / 2, w)]];
    }
  }
  const cuts = many && !rigid ? cutsIn(folded) : null;
  const soft = cuts ? bendsIn(folded) : null;
  const facing = soft ? new Map(pieces.map((q) => [q.facet, q.front])) : null;
  const area = soft ? new Map(pieces.map((q) => [q.facet, Math.abs(doubleArea(q.points)) / 2])) : null;
  const slots = pieces.map((piece, i): PaperSlot => {
    const facet = folded.facets[piece.facet]!;
    // Depth: the shadows other panels throw on this one, drawn on the panel itself and clipped to it, and the edges of
    // the layers pressed through from beneath it (`r`, already cut to the panel). Whatever lies over the panel is
    // painted later and covers them, so a shadow never shows through a layer between its caster and where it falls.
    const cast = many && piece.shade && piece.shade.lit > 0 && piece.shade.wide.length ? piece.shade : null;
    const perimeter = piece.points.reduce((sum, a, k) => {
      const b = piece.points[(k + 1) % piece.points.length]!;
      return sum + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }, 0);
    const width = 2 * Math.abs(doubleArea(piece.points)) / Math.max(0.001, perimeter);
    const ridges = many && !compact ? (piece.ridges ?? []) : [];
    const fill = piece.front || rigid ? shade(piece.front ? PAPER : FLIP, piece.light) : shade(UNDER, piece.light * 0.6);
    // A folded model's panel is outlined in its own colour (no hairline between flat neighbours), and only the edges
    // that are creased (or the sheet's own) are drawn on top as a seam.
    const outlined = piece.seams && piece.seams.length === piece.points.length;
    // The line colour starts as the paper's own (a sheet lying flat is one square, with no seam, not even a hairline)
    // and turns into the crease colour as the first crease forms.
    const mixed = (to: string, share: number) => (share >= 0.995 ? to : share <= 0.005 ? fill : `color-mix(in srgb, ${to} ${Math.round(share * 100)}%, ${fill})`);
    const seam = outlined ? mixed(CREASE, ink) : fill;
    // Such a panel has no outline of its own: a stroke round it would paint over a crease that another panel drew
    // earlier (a pale tick across the line, or a gap in it). Its uncreased cuts get a trimmed stroke instead (`q`).
    // A panel of a fold that keeps its face is outlined like the note, a little darker; the line comes up with the
    // fold, from nothing, so while the sheet lies flat its cuts do not show and its edge is the rim's alone.
    const line = many ? PANEL_LINE * folding : 0;
    const seams = outlined ? (seamsByPanel?.[i] ?? piece.seams!) : [];
    // The cuts that are not creased are closed in the panel's own colour. In a fold that keeps its face those are
    // its cuts while it lies flat, and the closing line lets go as the panels' own outlines arrive.
    const runs = piece.points.length / facet.poly.length;
    // Where the paper only bends there is no line at all, except where the bend itself is the paper's outline: between a
    // strip that faces you and one that has turned its back.
    const edge = piece.points.map((_, k) => Math.floor(k / runs));
    const bent = soft && edge.map((e) => { const other = soft[piece.facet]![e]!; return other >= 0 && facing!.get(other) === piece.front; });
    // Those cuts, and every cut of a sheet that still lies flat, are closed by laying the panel a hair over its
    // neighbour: paper, its shadow and its print all carry on across the line, so a curl is one surface.
    // Never past the neighbour's middle: one turned edge-on is a sliver, and what is beyond it is the curl's outline.
    const lap = cuts
      ? edge.map((e, k) => {
          if (!cuts[piece.facet]![e]! || (crisp >= 1 && !bent![k]!)) return 0;
          const [a, b] = [piece.points[e * runs]!, piece.points[((e + 1) * runs) % piece.points.length]!];
          return Math.min(LAP, (0.5 * (area!.get(soft![piece.facet]![e]!) ?? Infinity)) / Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1])));
        })
      : [];
    const over = lapsOf(piece.points, lap);
    // A model's own lines are not there while it lies flat; they come in as the rim's soft line goes out.
    const on = crisp >= 1 ? '' : `;opacity:${n4(crisp)}`;
    // The face is printed on one panel; on the rest it fades as the sheet folds, so it is never left hanging off a
    // panel that moved away. A model with no face prints none, on any panel, at any point of its folding.
    const onPanel = piece.facet === folded.panel;
    const strength = onPanel ? 1 : clamp(1 - p.paper.amount * 3, 0, 1);
    const printed = !rigid && piece.front && (onPanel || facet.face) && strength > 0.02;
    return {
      d: cuts ? outlineOf(piece) + over : pathOf(piece.points) + (piece.bridges ?? []).map(pathOf).join(''),
      style: `fill:${fill};stroke:${many ? 'none' : HALO.stroke}`,
      cast: cast ? { outline: outlineOf(piece) + over, wide: cast.wide.map(pathOf).join(''), opacity: CAST_OPACITY * cast.lit * clamp(p.paper.amount * 3, 0, 1) } : null,
      ridges: ridges.map(([a, b, weight]) => stripOf(a, b, weight * RIDGE.width * fine * clamp(width - 0.8, 0, 1))).join(''),
      cuts: {
        d: outlined ? cutsOf(piece.points, seams.map((s) => s > CREASE_NONE), cutWidth) : '',
        width: cutWidth,
        style: `fill:none;stroke:${fill}`,
      },
      forming: { d: outlined ? formingOf(piece.points, seams, edgeWidth) : '', style: `fill:${seam};stroke:none${on}` },
      seams: outlined
        ? { d: seamsOf(piece.points, seams.map((s) => s >= CREASE_FULL)), width: edgeWidth, style: `fill:none;stroke:${seam}${on}` }
        : { d: bent && line > 0 ? seamsOf(piece.points, bent.map((b) => !b)) : '', width: HALO.width * fine, style: `fill:none;stroke:rgb(0 0 0 / ${n4(line)});stroke-linecap:butt` },
      print: printed ? { opacity: strength, clip: outlineOf({ points: facet.poly }) + lapsOf(facet.poly, facet.poly.map((_, e) => (cuts?.[piece.facet]![e] ? LAP * 2 : 0))), m: piece.m } : null,
    };
  });

  const rim = many && crisp < 1 ? rimPath(folded, pieces) : '';
  // The model's own shadow on the page beneath it: the whole silhouette, thrown a little and blurred, so the form stands off the page.
  const ground = depth && many ? 0.26 * clamp(p.paper.amount * 3, 0, 1) : 0;
  const drawing: PaperDrawing = {
    size,
    fit,
    paper: {
      silhouette,
      slots,
      rim: rim ? { d: rim, opacity: 1 - crisp } : null,
      ground: ground >= 0.005 ? { d: pieces.map((q) => outlineOf(q)).join(''), opacity: ground, t: [] } : null,
    },
  };
  if (rigid) memo.drawing = drawing;
  return drawing;
}

/**
 * Where the light throws the model's shadow: down and to the right on the page, however the model is turned. Higher
 * off the page it falls further away and thins out, which is what makes a flying crane fly.
 */
function castOn(ground: Paper['ground'], p: Pose): Paper['ground'] {
  if (!ground) return null;
  const height = clamp(-p.y, 0, 8) + (poseDef(p.paper.name).flies ? p.paper.amount * 1.2 : 0);
  const [dx, dy] = [0.45 + height * 0.22, 0.8 + height * 0.75];
  const r = (-p.rot * Math.PI) / 180;
  return {
    d: ground.d,
    opacity: ground.opacity / (1 + height * 0.16),
    t: [['translate', dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)]],
  };
}

/** The map that prints the face on a panel, as an attribute. */
export const printAttr = (m: Piece['m']) => `matrix(${m.map(n4).join(' ')})`;

/** One step of an SVG transform list, with its numbers. */
export type Op =
  | readonly ['translate', number, number]
  | readonly ['rotate', number, number?, number?]
  | readonly ['scale', number, number?]
  | readonly ['skewX' | 'skewY', number];
/** An SVG transform list, applied left to right. */
export type Transform = readonly Op[];

type Side = 'L' | 'R';
interface Shown { t: Transform; opacity: number }

/** One frame of the buddy: the paper, the face and its props, as numbers and paths. */
export interface Scene {
  rig: Transform;
  look: Shown;
  eyes: Transform;
  mouth: { t: Transform; d: string };
  eye: Record<Side, { t: Transform; d: string }>;
  glint: Record<Side, { t: Transform; r: number; opacity: number }>;
  /** `t` is null while the lens is put away (it keeps its last place). */
  magnifier: { t: Transform | null; opacity: number };
  /** A transform for each doodle while any idea shows, else none. */
  ideas: { opacity: number; doodles: Transform[] };
  sheets: Shown[];
  zz: { t: Transform | null; opacity: number }[];
  dots: { opacity: number; at: { cx: number; cy: number; r: number } | null }[];
  sparks: Shown[];
  marks: Transform;
  ink: { d: string; offset: number; opacity: number };
  pencil: Shown;
  paper: Paper;
}

const hidden = (x: number) => Number(n(x)) === 0;
const at = (x: number, y: number): Transform => [['translate', x, y]];
/** About the middle of the note. */
const MID: Op = ['translate', 12, 12];
const BACK_MID: Op = ['translate', -12, -12];

export function scene(p: Pose, size = 88): Scene {
  // Below MAGNIFIER_MIN pixels the lens is a smudge over the mouth: the face does the checking on its own.
  const lens = size < MAGNIFIER_MIN ? 0 : clamp(p.magnifier, 0, 1);
  // 3D lean simulated with shear and scale: yaw tilts left/right, pitch tilts forward/back, z pops/recedes.
  const zScale = 1 + p.z * 0.015;
  const paper = drawPaper(p, size);
  const rig: Transform = [
    ['translate', p.x, p.y], ['rotate', p.rot, 12, 12], ['translate', 12, 20.5], ['scale', p.sx * zScale, p.sy * zScale],
    ['skewX', p.yaw * 0.4], ['skewY', p.pitch * 0.3], ['translate', -12, -20.5], ...paper.fit,
  ];

  const eye = {} as Scene['eye'];
  const glints = {} as Scene['glint'];
  for (const side of [-1, 1] as const) {
    const k = side < 0 ? 'L' : 'R';
    // The eye behind the lens looks bigger.
    const e = eyeOf(p, side);
    if (side === MAGNIFIER.eye) [e.w, e.h] = [e.w * (1 + 0.28 * lens), e.h * (1 + 0.22 * lens)];
    // Turning to look, the eye further away narrows a little.
    e.w *= 1 - 0.1 * clamp(side * p.gx, 0, 1);
    const g = glint(e, side, p.gx, p.gy, p.blink);
    eye[k] = { t: at(e.x, e.y), d: eyePath(e, side, p.blink) };
    glints[k] = { t: at(e.x + g.x, e.y + g.y), r: g.r, opacity: g.opacity };
  }

  const ideas = p.ideas > 0 ? THOUGHT_DOODLES.doodles.map((pos, i): Transform => {
    const phase = p.time * (1 + i * 0.09) + i * 2.4;
    const appear = ease(EASE.pop, clamp((p.ideas - i * 0.15) / 0.5, 0, 1));
    return [['translate', pos.x + Math.cos(phase) * 0.25, pos.y + Math.sin(phase) * 0.2], ['scale', pos.scale * appear], ['rotate', pos.rot + Math.sin(phase) * 7]];
  }) : [];

  // The pad behind: a corner of the next sheets peeks out, fans when the pointer
  // arrives and flicks while it checks. Parallax: sheets behind shift opposite to lean for depth.
  // Before a fold that leaves the pad it squares up under the note (`tuck`): every sheet turns and slides home and
  // draws in a touch, until the taut note covers all of it. Only then is it taken away, so it never fades.
  const out = 1 - clamp(p.tuck, 0, 1);
  const sheets = SHEETS.map((s, i): Shown => {
    const a = (s.a + s.fan * p.fan + s.flick * p.riffle) * out;
    const lift = i === 0 ? p.riffle * 0.8 : 0;
    // Parallax: sheets behind shift opposite to yaw/pitch, further sheets shift more.
    const depth = (i + 1) * 0.15;
    const t: Op[] = [['rotate', a, SHEET.x, SHEET.y + SHEET.size], ['translate', (s.d - p.yaw * depth) * out, (s.d - lift + p.pitch * depth) * out]];
    if (out < 1) t.push(MID, ['scale', 1 - PAD_INSET * (1 - out)], BACK_MID);
    return { t, opacity: p.pad >= 0.5 ? 1 : 0 };
  });

  const zz = [0, 1].map((i) => {
    const q = (p.time / 2.8 + i * 0.5) % 1;
    const opacity = p.zz * Math.sin(Math.PI * q);
    return { opacity, t: hidden(opacity) ? null : [['translate', 17.4 + q * 1.8, 6.2 - q * 3.4], ['scale', 0.5 + 0.65 * q]] as Transform };
  });

  const dots = THOUGHTS.map((b, i) => {
    const on = clamp(p.think * 3.2 - i * 0.9, 0, 1);
    const bob = Math.sin(p.time * 2.4 + i * 1.3) * 0.25;
    return { opacity: on, at: on ? { cx: b.x, cy: b.y + bob + (1 - on) * 1.2, r: Math.max(b.r * ease(EASE.pop, on), 0) } : null };
  });

  const sparks = SPARKS.map((s): Shown => {
    const local = clamp((p.spark - s.at) / 0.45, 0, 1);
    const k = local > 0 && local < 1 ? Math.sin(Math.PI * local) ** 0.7 : 0;
    return { t: [['translate', s.x, s.y], ['rotate', local * 90], ['scale', s.s * k]], opacity: k > 0.01 ? 1 : 0 };
  });

  // The pencil and its mark ride on top of the paper, moved with the pose's turn.
  const v = poseDef(p.paper.name).view;
  const w = p.paper.amount;
  // The pencil rides the end of its mark, tilted up and away to the left, wobbling as it writes.
  const [tx, ty] = along(p.mark, p.pen);
  const away = (1 - p.pena) * 4;
  const wobble = p.pena * p.ink * Math.sin(p.time * 30) * 4;

  return {
    rig,
    // The face's frame is the sheet's: slid, scaled and turned to where this fold prints it, then drifting with the gaze.
    look: {
      t: [['translate', p.gx * 0.3, p.gy * 0.25]],
      opacity: clamp(p.face, 0, 1),
    },
    eyes: at(p.gx * 0.8, p.gy * 0.6),
    mouth: { t: at(p.mx, p.my), d: mouthPath(p.mw, p.mb, p.mwave, p.mt, clamp(p.mo, 0, 1)) },
    eye,
    glint: glints,
    // The lens is held over one eye and goes where it looks. Picked up, it rises to the eye from the folded corner.
    magnifier: {
      opacity: clamp(lens * 2.5, 0, 1),
      t: lens > 0 ? at(clamp(p.gx, -1, 1) * 0.8 + (1 - lens) * 2.2, clamp(p.gy, -1, 1) * 0.65 + (1 - lens) * 3.4) : null,
    },
    ideas: { opacity: size < MAGNIFIER_MIN ? 0 : clamp(p.ideas, 0, 1), doodles: ideas },
    sheets,
    zz,
    dots,
    sparks,
    marks: [['translate', v.x * w, v.y * w], ['rotate', v.rz * w, 12, 12], MID, ['scale', lerp(1, v.s, w)], BACK_MID],
    ink: { d: markPath(p.mark), offset: 1 - p.pen, opacity: p.ink * 0.7 },
    pencil: { t: [['translate', tx - away * 0.6, ty + away * 0.8], ['rotate', -140 + wobble]], opacity: clamp(p.pena * 1.5, 0, 1) },
    paper: { ...paper.paper, ground: castOn(paper.paper.ground, p) },
  };
}

/** A transform list as an attribute, its numbers written with `num`. */
export const transformAttr = (t: Transform, num: (x: number) => string = n4) =>
  t.map(([fn, ...args]) => `${fn}(${(args as (number | undefined)[]).flatMap((x) => (x === undefined ? [] : [num(x)])).join(' ')})`).join(' ');

/**
 * A scene as the attributes of the parts Buddy.tsx mounts, keyed `part:attr`. The rig, the face's place and the pad
 * are written to four decimals (their turns and scales carry far), the face's own parts and props to two.
 */
export function toAttrs(s: Scene): Frame {
  const t2 = (t: Transform) => transformAttr(t, n);
  const t4 = (t: Transform) => transformAttr(t, n4);
  const f: Frame = {
    'rig:transform': t4(s.rig),
    'look:transform': t4(s.look.t),
    'look:opacity': n4(s.look.opacity),
    'eyes:transform': t2(s.eyes),
    'mouth:transform': t2(s.mouth.t),
    'mouth:d': s.mouth.d,
    'magnifier:opacity': n(s.magnifier.opacity),
    'ideas:opacity': n(s.ideas.opacity),
  };
  if (s.magnifier.t) f['magnifier:transform'] = t2(s.magnifier.t);
  for (const [i, t] of s.ideas.doodles.entries()) f[`idea${i}:transform`] = t2(t);
  for (const k of ['L', 'R'] as const) {
    f[`eye${k}:transform`] = t2(s.eye[k].t);
    f[`eye${k}:d`] = s.eye[k].d;
    f[`glint${k}:transform`] = t2(s.glint[k].t);
    f[`glint${k}:r`] = n(s.glint[k].r);
    f[`glint${k}:opacity`] = n(s.glint[k].opacity);
  }
  const { silhouette, slots, rim, ground } = s.paper;
  f['silhouette:display'] = silhouette ? 'inline' : 'none';
  if (silhouette) {
    f['silhouette:d'] = silhouette.d;
    f['silhouette:opacity'] = n4(silhouette.opacity);
    f['silhouette:stroke-width'] = n4(silhouette.width);
  }
  for (const [i, slot] of slots.entries()) {
    f[`s${i}:display`] = 'inline';
    f[`p${i}:d`] = slot.d;
    f[`h${i}:display`] = slot.cast ? 'inline' : 'none';
    if (slot.cast) {
      f[`k${i}:d`] = slot.cast.outline;
      f[`ha${i}:d`] = slot.cast.wide;
      f[`ha${i}:opacity`] = n4(slot.cast.opacity);
    }
    f[`r${i}:d`] = slot.ridges;
    f[`p${i}:style`] = slot.style;
    f[`q${i}:d`] = slot.cuts.d;
    f[`q${i}:style`] = slot.cuts.style;
    f[`q${i}:stroke-width`] = n4(slot.cuts.width);
    f[`w${i}:d`] = slot.forming.d;
    f[`w${i}:style`] = slot.forming.style;
    f[`e${i}:d`] = slot.seams.d;
    f[`e${i}:stroke-width`] = n4(slot.seams.width);
    f[`e${i}:style`] = slot.seams.style;
    f[`f${i}:display`] = slot.print ? 'inline' : 'none';
    if (slot.print) {
      f[`f${i}:opacity`] = n4(slot.print.opacity);
      f[`c${i}:d`] = slot.print.clip;
      f[`f${i}:transform`] = printAttr(slot.print.m);
    }
  }
  f['rim:display'] = rim ? 'inline' : 'none';
  if (rim) {
    f['rim:d'] = rim.d;
    f['rim:opacity'] = n4(rim.opacity);
  }
  f['ground:display'] = ground ? 'inline' : 'none';
  if (ground) {
    f['ground:d'] = ground.d;
    f['ground:transform'] = t2(ground.t);
    f['ground:opacity'] = n4(ground.opacity);
  }
  for (const [i, sh] of s.sheets.entries()) {
    f[`sheet${i}:transform`] = t4(sh.t);
    f[`sheet${i}:opacity`] = n(sh.opacity);
  }
  for (const [i, z] of s.zz.entries()) {
    f[`z${i + 1}:opacity`] = n(z.opacity);
    if (z.t) f[`z${i + 1}:transform`] = t2(z.t);
  }
  for (const [i, d] of s.dots.entries()) {
    f[`dot${i}:opacity`] = n(d.opacity);
    if (!d.at) continue;
    f[`dot${i}:cx`] = n(d.at.cx);
    f[`dot${i}:cy`] = n(d.at.cy);
    f[`dot${i}:r`] = n(d.at.r);
  }
  for (const [i, sp] of s.sparks.entries()) {
    f[`spark${i}:transform`] = t2(sp.t);
    f[`spark${i}:opacity`] = n(sp.opacity);
  }
  f['marks:transform'] = t2(s.marks);
  f['ink:d'] = s.ink.d;
  f['ink:stroke-dashoffset'] = n(s.ink.offset);
  f['ink:opacity'] = n(s.ink.opacity);
  f['pencil:transform'] = t2(s.pencil.t);
  f['pencil:opacity'] = n(s.pencil.opacity);
  return f;
}

/** The frame for `p` at `size` pixels: `toAttrs(scene(p, size))`. */
export const describe = (p: Pose, size = 88): Frame => toAttrs(scene(p, size));
