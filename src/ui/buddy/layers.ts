/*
  Draw order for folded paper.

  A painter's sort by pairwise comparison is not transitive: with a wing swinging
  across a body made of two stacked layers, a depth tie-break can put the back layer
  in front for a few frames, which reads as the model turning inside out. This sorts
  properly: for every pair of panels that overlap on screen, one is entirely on the
  eye's side of the other's plane (so it draws after it); those facts make a graph,
  drawn in topological order. Panels that give no usable fact (they cross, or lie in
  one plane) fall back to depth. Stacked layers a hair apart can still end in a ring
  beside a crease: it is broken where the panels overlap least, so a sliver at the
  hinge gives way and never a whole wing.

  Panels that only touch along an edge are ordered too, so the lines of the one behind
  do not show over the one in front, but only as a preference. Two panels hinged at a
  ridge are each behind the other's plane, so which goes first can turn over on a
  rounding error; as a firm fact that made a ring with the real overlaps, and breaking
  the ring buried a panel under the one it lies on for a few frames.
*/

import { facesYou, doubleArea, EYE, type V3 } from './mat';

type V2 = readonly [number, number];

export interface Sheetlet {
  /** Corners in 3D, after the view turn (the eye is at (12, 12, EYE)). */
  pts: readonly V3[];
  /** Unit normal. */
  n: V3;
  /** Corners on screen, after perspective. */
  screen: readonly V2[];
  /** Centre in 3D. */
  c: V3;
  /** How strongly each edge shows as a line, 0 to 1, where that is known. */
  seams?: readonly number[];
}

const EPS = 5e-3;

/** How far past a panel's edge its lines reach: neighbours closer than this paint over each other's edges. */
const REACH_OF_LINES = 0.08;

/** How far two panels reach over each other on screen (with `apart` < 0, how far they are within that reach): 0 when they do not. */
export function overlap(a: readonly V2[], b: readonly V2[], apart = 0.02): number {
  let least = Infinity;
  // Separating axis on convex polygons; touching edges do not count as overlap (`apart` > 0), or panels that only
  // come within reach of each other do (`apart` < 0).
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const ax = -(q[1] - p[1]);
      const ay = q[0] - p[0];
      const len = Math.hypot(ax, ay);
      // Two corners in one place (a fan's pinched foot) have no edge between them to separate anything.
      if (len < 1e-9) continue;
      let [lo1, hi1, lo2, hi2] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const v of a) {
        const d = (v[0] * ax + v[1] * ay) / len;
        lo1 = Math.min(lo1, d);
        hi1 = Math.max(hi1, d);
      }
      for (const v of b) {
        const d = (v[0] * ax + v[1] * ay) / len;
        lo2 = Math.min(lo2, d);
        hi2 = Math.max(hi2, d);
      }
      const reach = Math.min(hi1 - lo2, hi2 - lo1);
      if (reach <= apart) return 0;
      least = Math.min(least, reach);
    }
  }
  return least - Math.min(apart, 0);
}

/** A panel lies on one side of a plane when it reaches this many times further out there than on the other side. */
const MOSTLY = 6;

/**
 * +1 when `a` lies on the eye's side of `b`'s plane, -1 on the far side, 0 when it straddles or lies in it. With
 * `mostly`, a panel that only dips through the plane by a hair (a flap at its own crease) goes by where the rest is.
 */
function side(a: Sheetlet, b: Sheetlet, mostly = false): number {
  const o = b.pts[0]!;
  const eye = (EYE - o[2]) * b.n[2] + (12 - o[0]) * b.n[0] + (12 - o[1]) * b.n[1];
  const toward = eye >= 0 ? 1 : -1;
  let near = 0;
  let far = 0;
  for (const p of a.pts) {
    const d = ((p[0] - o[0]) * b.n[0] + (p[1] - o[1]) * b.n[1] + (p[2] - o[2]) * b.n[2]) * toward;
    if (d > EPS) near = Math.max(near, d);
    else if (d < -EPS) far = Math.max(far, -d);
  }
  const least = mostly ? MOSTLY : Infinity;
  if (near && (!far || near > far * least)) return 1;
  if (far && (!near || far > near * least)) return -1;
  return 0;
}

/** How strongly the edge of `a` that runs along its neighbour `b` shows as a line. */
function lineAgainst(a: Sheetlet, b: Sheetlet): number {
  const wind = doubleArea(a.screen) < 0 ? -1 : 1;
  let line = 0;
  for (const [e, p] of a.screen.entries()) {
    const seam = a.seams?.[e] ?? 0;
    const q = a.screen[(e + 1) % a.screen.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (seam <= line || len < 1e-9) continue;
    const apart = Math.min(...b.screen.map((v) => (((v[0] - p[0]) * (q[1] - p[1]) - (v[1] - p[1]) * (q[0] - p[0])) / len) * wind));
    if (Math.abs(apart) < REACH_OF_LINES) line = seam;
  }
  return line;
}

/** The order to draw `items` in, back to front, as indices. */
export function paintOrder(items: readonly Sheetlet[]): number[] {
  const n = items.length;
  const after: [to: number, reach: number][][] = Array.from({ length: n }, () => []);
  // How many panels must still be drawn before each one: `firm` where they overlap, `loose` where they only touch.
  const firm = new Array<number>(n).fill(0);
  const loose = new Array<number>(n).fill(0);
  // How much of each panel those firm ones cover, in all.
  const under = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const A = items[i]!;
      const B = items[j]!;
      const over = overlap(A.screen, B.screen);
      // Panels that only meet at an edge still paint their lines a little over each other, so a layer behind goes
      // first there too: its reverse side would show as a pale line along the edge of the layer in front.
      if (!over && !overlap(A.screen, B.screen, -REACH_OF_LINES)) continue;
      const edge = (from: number, to: number) => {
        after[from]!.push([to, over]);
        (over ? firm : loose)[to]!++;
        under[to]! += over;
      };
      // Is A in front of B's plane, or B in front of A's?
      let s = side(A, B);
      if (s === 0) s = -side(B, A);
      if (s === 0) s = side(A, B, true) || -side(B, A, true);
      if (s > 0) edge(j, i);
      else if (s < 0) edge(i, j);
      // Side by side in one layer. A folded edge lying against flat paper goes on top, or half its line is painted over
      // for as long as the rest of the pile happens to put it first, and comes back at once when that changes.
      else if (!over) {
        const more = lineAgainst(A, B) - lineAgainst(B, A);
        if (Math.abs(more) > 0.5) more > 0 ? edge(j, i) : edge(i, j);
      }
      // No plane separates them (they lie together or cross): the one whose face looks at the eye goes on top, so a
      // reverse side never covers a front side it only touches; two facing the same way go by depth.
      else if (facesYou(A.n, A.c) !== facesYou(B.n, B.c)) facesYou(A.n, A.c) ? edge(j, i) : edge(i, j);
      else if (Math.abs(A.c[2] - B.c[2]) > 1e-6) A.c[2] > B.c[2] ? edge(j, i) : edge(i, j);
    }
  }
  const done = new Array<boolean>(n).fill(false);
  const out: number[] = [];
  /** The deepest panel left that passes `free`. */
  const deepest = (free: (i: number) => boolean) => {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!done[i] && free(i) && (pick < 0 || items[i]!.c[2] < items[pick]!.c[2])) pick = i;
    return pick;
  };
  for (let k = 0; k < n; k++) {
    let pick = deepest((i) => firm[i] === 0 && loose[i] === 0);
    // Only panels that touch disagree: the overlaps decide.
    if (pick < 0) pick = deepest((i) => firm[i] === 0);
    // A ring of overlaps: the panel the others cover least goes first.
    if (pick < 0) {
      for (let i = 0; i < n; i++) if (!done[i] && (pick < 0 || under[i]! < under[pick]! - 1e-6)) pick = i;
    }
    done[pick] = true;
    out.push(pick);
    for (const [t, reach] of after[pick]!) {
      (reach ? firm : loose)[t]!--;
      under[t]! -= reach;
    }
  }
  return out;
}

// ---- Shadows --------------------------------------------------------------------------

/** Towards the light that throws shadows: upper left, in front of the page. Lower than the light that shades the panels, so one layer of paper still throws a rim you can see. */
const SUN: V3 = (() => {
  const v = [-0.46, -0.72, 0.6];
  const l = Math.hypot(...v);
  return [v[0]! / l, v[1]! / l, v[2]! / l];
})();
/** Paper has thickness: a layer resting on another still throws a rim this high, reached once it stands `CONTACT_AT` clear. */
const CONTACT = 0.08;
const CONTACT_AT = 0.03;
/** The furthest a shadow is thrown, in the buddy's units, however low the light falls on its panel. */
const REACH = 2.2;
/** How far the blur carries a shadow past its own edge. */
const BLEED = 0.9;

/** The shadows that fall on one panel. */
export interface Shade {
  /** Each caster projected onto the receiver, in screen space. */
  wide: V2[][];
  /** How squarely the light meets the panel's visible side: 0 when it is turned from the light (no shadow shows), up to 1. */
  lit: number;
}

const screenOf = (p: V3): V2 => {
  const k = EYE / (EYE - p[2]);
  return [12 + (p[0] - 12) * k, 12 + (p[1] - 12) * k];
};
const boxOf = (pts: readonly V2[]) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1] as const;
};
/** The panel's side that faces the eye, as a unit normal. */
const visible = (b: Sheetlet): V3 => (facesYou(b.n, b.c) ? b.n : [-b.n[0], -b.n[1], -b.n[2]]);

/**
 * A shadow as it lands on a panel. Shadows are blurred, so one that only touches the panel's edge (two panels side by
 * side, a degree out of flat) would bleed a dark band onto it that is there one frame and not the last. Such a
 * shadow is held off the edge by as much as the blur carries, and comes in as far as it truly reaches onto the panel.
 */
function landing(shadow: V2[], poly: readonly V2[]): V2[] {
  const wind = doubleArea(poly) < 0 ? -1 : 1;
  // The edge that comes nearest to parting the two, and how far the shadow reaches in over it.
  let [reach, ox, oy] = [Infinity, 0, 0];
  for (const [k, p] of poly.entries()) {
    const q = poly[(k + 1) % poly.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-6) continue;
    const [nx, ny] = [((q[1] - p[1]) / len) * wind, (-(q[0] - p[0]) / len) * wind];
    const inside = -Math.min(...shadow.map(([x, y]) => (x - p[0]) * nx + (y - p[1]) * ny));
    if (inside < reach) [reach, ox, oy] = [inside, nx, ny];
  }
  const off = BLEED * (1 - ramp(reach, 0, BLEED));
  return off < 1e-3 || reach === Infinity ? shadow : shadow.map(([x, y]) => [x + ox * off, y + oy * off]);
}

/**
 * The shadows on every panel: each other panel's corners that stand clear of this one's visible side, thrown along
 * the light onto its plane. Everything here grows from nothing: a panel lying in the plane throws no shadow, one
 * that lifts off it throws one that starts under its own edge, and a panel turning from the light loses its
 * shadows by degrees. Nothing is switched on or off, so nothing pops while paper moves. Shadows are kept by the
 * panel they fall on, so they can be drawn on it (and under whatever lies over it) as one shape.
 *
 * Where two panels overlap, only the one painted later shades the other. A shadow begins under the panel that throws it, and that part is
 * hidden only when the panel is drawn on top. One drawn underneath (panels that cross, or a ring of overlaps the
 * painter had to break) would leave its whole outline as a dark patch on the panel covering it. `order` is the paint
 * order, back to front.
 */
export function shadesOf(items: readonly Sheetlet[], order: readonly number[] = paintOrder(items)): Shade[] {
  const boxes = items.map((x) => boxOf(x.screen));
  const at = new Array<number>(items.length).fill(0);
  for (const [pos, panel] of order.entries()) at[panel] = pos;
  return items.map((B, j) => {
    const nv = visible(B);
    const facing = nv[0] * SUN[0] + nv[1] * SUN[1] + nv[2] * SUN[2];
    const out: Shade = { wide: [], lit: Math.min(1, Math.max(0, facing / 0.25)) };
    if (out.lit <= 0) return out;
    const slope = Math.max(facing, 0.2);
    const [bx0, by0, bx1, by1] = boxes[j]!;
    for (const [i, A] of items.entries()) {
      if (i === j) continue;
      const [ax0, ay0, ax1, ay1] = boxes[i]!;
      if (ax0 > bx1 || ay0 > by1 || ax1 + REACH < bx0 || ay1 + REACH < by0) continue;
      // Side-by-side panels can shade each other however the painter breaks their tie.
      if (at[i]! < at[j]! && overlap(A.screen, B.screen)) continue;
      const d = A.pts.map((p) => (p[0] - B.c[0]) * nv[0] + (p[1] - B.c[1]) * nv[1] + (p[2] - B.c[2]) * nv[2]);
      if (Math.max(...d) <= 1e-4) continue;
      // Only the part of the caster on the visible side of the plane throws a shadow on it.
      const part: [V3, number][] = [];
      for (let k = 0; k < A.pts.length; k++) {
        const p = A.pts[k]!;
        const q = A.pts[(k + 1) % A.pts.length]!;
        const [dp, dq] = [d[k]!, d[(k + 1) % A.pts.length]!];
        if (dp >= 0) part.push([p, dp]);
        if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
          const t = dp / (dp - dq);
          part.push([[p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t], 0]);
        }
      }
      if (part.length < 3) continue;
      // Wound one way, so shadows that overlap add up to one shape and never cut holes in each other.
      const thrown = () => {
        const out = part.map(([p, h]) => {
          const up = h + CONTACT * Math.min(1, h / CONTACT_AT);
          const t = Math.min(up / slope, REACH);
          return screenOf([p[0] - SUN[0] * t, p[1] - SUN[1] * t, p[2] - SUN[2] * t]);
        });
        return doubleArea(out) < 0 ? out.reverse() : out;
      };
      out.wide.push(landing(thrown(), B.screen));
    }
    return out;
  });
}

// ---- Layers showing through ------------------------------------------------------------

/** A line pressed into a panel by an edge of the paper lying just beneath it: its ends on screen and how strongly it shows (0..1). */
export type Ridge = [a: V2, b: V2, weight: number];

const ramp = (x: number, lo: number, hi: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
/**
 * How far under a panel an edge has to lie before it counts as a layer beneath: none of it at the first figure, all of
 * it at the second, which is still less than one layer of the stack. A neighbour in the panel's own layer, a hair
 * under it while a fold is a degree or two short of flat, presses nothing through, so no ridge is there one frame and
 * gone when the fold lands.
 */
const BENEATH = [0.004, 0.03] as const;
/** Layers closer than `NEAR` press their edges through in full; by `FAR` nothing shows. */
const NEAR = 0.12;
const FAR = 0.8;
/** How far inside its true place the raw edge of a layer beneath is drawn. */
const STEP_IN = 0.24;

/**
 * The part of the line from `a` to `b` that lies on the convex panel `poly`, or within `margin` outside it, as the
 * shares of the way along the line where it starts and ends.
 */
function span(a: V2, b: V2, poly: readonly V2[], margin: number): [number, number] | null {
  const wind = doubleArea(poly) < 0 ? -1 : 1;
  let [t0, t1] = [0, 1];
  for (const [k, p] of poly.entries()) {
    const q = poly[(k + 1) % poly.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-9) continue;
    // Outward normal of this edge.
    const [nx, ny] = [((q[1] - p[1]) / len) * wind, (-(q[0] - p[0]) / len) * wind];
    const da = (a[0] - p[0]) * nx + (a[1] - p[1]) * ny - margin;
    const db = (b[0] - p[0]) * nx + (b[1] - p[1]) * ny - margin;
    if (da > 0 && db > 0) return null;
    if (da > 0) t0 = Math.max(t0, da / (da - db));
    else if (db > 0) t1 = Math.min(t1, da / (da - db));
  }
  return t1 - t0 < 1e-6 ? null : [t0, t1];
}

/**
 * Folded flat, paper is a stack, and a stack is not a blank silhouette: the edges of the layer beneath press a faint
 * ridge into the one on top. For every panel, the creased and raw edges of panels lying close under it and nearly
 * parallel to it. `seams[q][e]` is how strongly panel q's edge e shows as a line (0 for a cut no fold has used) and
 * `across[q][e]` the panel on its other side (-1 for none): a panel's own hinges are not ridges on it. A ridge
 * fades in as the layer beneath comes to rest against the panel, so it never pops. Each is cut to the panel it shows
 * on, so it can be drawn over that panel without a clip. The margin of that cut carries a ridge across the seam between
 * two flat neighbours, where the later one's edge is painted over the earlier.
 *
 * How far beneath is measured where the ridge is drawn, not over the whole edge. A flap starting to fold away behind
 * the sheet has its far corner well under the plane of the panel it hinges on, and none of it is under the panel: taken
 * as a whole its edge counted as a layer beneath, and left a dark tick on that panel at the end of the crease.
 */
export function ridgesOf(items: readonly Sheetlet[], seams: readonly (readonly number[])[], across: readonly (readonly number[])[]): Ridge[][] {
  const boxes = items.map((x) => boxOf(x.screen));
  return items.map((P, i) => {
    const nv = visible(P);
    const out: Ridge[] = [];
    const [px0, py0, px1, py1] = boxes[i]!;
    for (const [j, Q] of items.entries()) {
      if (i === j) continue;
      const [qx0, qy0, qx1, qy1] = boxes[j]!;
      if (qx0 > px1 || qy0 > py1 || qx1 < px0 || qy1 < py0) continue;
      const level = ramp(Math.abs(nv[0] * Q.n[0] + nv[1] * Q.n[1] + nv[2] * Q.n[2]), 0.9, 0.995);
      if (level <= 0) continue;
      // How far each corner of the layer lies under the panel's plane. No part of it lies outside what its corners span.
      const under = Q.pts.map((p) => -((p[0] - P.c[0]) * nv[0] + (p[1] - P.c[1]) * nv[1] + (p[2] - P.c[2]) * nv[2]));
      const [least, most] = [Math.min(...under), Math.max(...under)];
      if (most <= BENEATH[0] || least >= FAR) continue;
      // How far under the panel the layer lies where it is seen at a place on screen: followed along the line of sight
      // to the layer's plane. Depth does not run evenly across the screen in perspective, so it is not read off the
      // corners by their places on screen.
      const sight = (Q.c[0] - 12) * Q.n[0] + (Q.c[1] - 12) * Q.n[1] + (Q.c[2] - EYE) * Q.n[2];
      const depthAt = ([x, y]: V2) => {
        const facing = (x - 12) * Q.n[0] + (y - 12) * Q.n[1] - EYE * Q.n[2];
        // Seen edge-on the layer has no place on screen to ask about.
        if (Math.abs(facing) < 1e-9) return (least + most) / 2;
        const reach = sight / facing;
        const depth = -((12 + (x - 12) * reach - P.c[0]) * nv[0] + (12 + (y - 12) * reach - P.c[1]) * nv[1] + (EYE - EYE * reach - P.c[2]) * nv[2]);
        return Math.min(most, Math.max(least, depth));
      };
      for (let e = 0; e < Q.pts.length; e++) {
        const s = seams[j]![e] ?? 0;
        if (s <= 0 || across[j]![e] === i) continue;
        const f = (e + 1) % Q.pts.length;
        let [a, b] = [Q.screen[e]!, Q.screen[f]!];
        let [t0, t1] = [0, 1];
        if (across[j]![e]! < 0) {
          // The sheet's own edge: layers folded edge to edge never line up to a hair, so the one beneath shows as a
          // second line just inside the top one's edge. That is what tells a stack from a single sheet.
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 1e-6) continue;
          let [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
          // Towards the middle of the layer: the mean of its corners, which is inside it. (The middle of its box is
          // not: on a right triangle that lies on the long edge, and the line would flip sides from frame to frame.)
          let [cx, cy] = [0, 0];
          for (const p of Q.screen) [cx, cy] = [cx + p[0] / Q.screen.length, cy + p[1] / Q.screen.length];
          if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) [nx, ny] = [-nx, -ny];
          // The line is the layer's, so it stays on the layer: no further in than half way across one seen as a
          // sliver, and cut where it would run out past the layer's other edges, onto whatever lies beside it.
          let deep = 0;
          for (const p of Q.screen) deep = Math.max(deep, (p[0] - a[0]) * nx + (p[1] - a[1]) * ny);
          if (deep < 1e-6) continue;
          const step = Math.min(STEP_IN, deep / 2);
          [a, b] = [[a[0] + nx * step, a[1] + ny * step], [b[0] + nx * step, b[1] + ny * step]];
          const own = span(a, b, Q.screen, 0);
          if (!own) continue;
          [t0, t1] = own;
        }
        const cut = span(a, b, P.screen, REACH_OF_LINES / 2);
        if (!cut) continue;
        [t0, t1] = [Math.max(t0, cut[0]), Math.min(t1, cut[1])];
        if (t1 - t0 < 1e-6) continue;
        const at = (t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const [from, to] = [at(t0), at(t1)];
        const depth = (depthAt(from) + depthAt(to)) / 2;
        const weight = s * level * ramp(depth, BENEATH[0], BENEATH[1]) * (1 - ramp(depth, NEAR, FAR));
        if (weight <= 0.01) continue;
        out.push([from, to, weight]);
      }
    }
    return out;
  });
}
