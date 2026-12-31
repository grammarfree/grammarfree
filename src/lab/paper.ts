/*
  Paper you fold step by step, the way a diagram is read: "fold the left corner to the middle", "turn it over",
  "lift the flap and squash it". From those steps it works out the crease pattern, which paper each fold carries, how
  the layers pile up and how the paper moves, and writes the sculpture the engine plays (src/ui/buddy/sculpt.ts).

  Folds are given as you see them: the square is 1 across from its top left corner, y down, and once the model has been
  turned over they are read off the side you are looking at. Paper is named by where it lay in the sheet at the start.

  Most steps are plain folds. A few in origami are not: to squash a flap or reverse a corner, several creases move at
  once and the paper has to find its way between two shapes without stretching. For those (`reform`) a recipe only says
  which creases are folded in the end; the way there is solved, so every panel keeps its size and shape.
*/

import { about, apply, compose, euler, ID, invert, SHEET, type Mat, type V3, type ViewTurn } from '../ui/buddy/mat';
import { split, type V2 } from '../ui/buddy/origami';
import { upright, type SculptDef, type SculptOp, type SculptShape, type SculptStep } from '../ui/buddy/sculpt';

/** A convex part of the sheet, as it lay at the start. */
export type Part = readonly V2[];

export interface PlainFold {
  from: V2;
  to: V2;
  /** A point on the side that moves. */
  toward: V2;
  /** Degrees, 180 (the default) for a flat fold. Positive folds towards you, negative behind. */
  angle?: number;
  /** Only the layers whose paper is in this part of the sheet (or one of these) are folded. */
  only?: Part | readonly Part[];
}

/** A crease in the sheet as it lay at the start, and how far it is folded: 180 (the default) is flat, positive towards you. */
export type Folded = readonly [from: V2, to: V2, angle?: number];
/** A line across the model as it lies now, through every layer there or only through one part of the sheet. */
export interface Across {
  from: V2;
  to: V2;
  only?: PlainFold['only'];
}

export interface Reform {
  /** Every crease that is folded once the step is done; any other line lies open. */
  creases?: readonly Folded[];
  /** Instead of `creases`: what changes, as lines across the model as it lies now. */
  folds?: readonly Across[];
  opens?: readonly Across[];
  /** Those folds send their paper in between the model's two halves, not around the outside of them. */
  inside?: boolean;
  /** A point of the sheet that stays where it is. */
  still: V2;
  /** Which way paper leaves the table on the way: 1 towards you, -1 away, by the point of the sheet it is. */
  lift?: (at: V2) => number;
  /** Paper that starts and ends in one place may move aside on the way (a body opening to let its neck through). */
  loose?: true | Part | readonly Part[];
}

interface Look {
  view?: Partial<ViewTurn>;
  time?: number;
}
/** A fold as a step keeps it: one that `opens` takes back the fold before it. */
type Made = PlainFold & { opens?: true };
type Step = { note: string; look: Look; over: boolean } & ({ folds: readonly Made[] } | { reform: Reform } | { turn: true });

type Line = readonly [V2, V2];
const EPS = 1e-6;
const put = (m: Mat, [x, y]: V2): V2 => {
  const [u, v] = apply(m, x, y, 0);
  return [u, v];
};
const alike = (m: Mat, n: Mat) => m.every((x, i) => Math.abs(x - n[i]!) < 1e-5);
const cross = (a: V2, b: V2, p: V2) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const off = ([a, b]: Line, p: V2) => Math.abs(cross(a, b, p)) / dist(a, b);
const middle = (poly: readonly V2[]): V2 => [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
const area = (poly: readonly V2[]) => Math.abs(poly.reduce((s, p, i) => s + cross([0, 0], p, poly[(i + 1) % poly.length]!), 0)) / 2;
/** Whether `p` is on the line, between its ends. */
const on = ([a, b]: Line, p: V2) => dist(a, p) + dist(p, b) < dist(a, b) + EPS;
/** The turn of `angle` degrees about the line a-b that brings the side `toward` is on up, towards the paper's front. */
const hinge = ([a, b]: Line, toward: V2, angle: number): Mat => (cross(a, b, toward) > 0 ? about([...a, 0], [...b, 0], angle) : about([...b, 0], [...a, 0], angle));

/** One part of the sheet, or several, as a list. */
export const parts = (only: Part | readonly Part[]): readonly Part[] => (typeof only[0]![0] === 'number' ? [only as Part] : (only as readonly Part[]));

/** How deep inside a convex polygon a point is (negative outside). */
function depth(poly: readonly V2[], p: V2) {
  const c = middle(poly);
  return Math.min(...poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    return (cross(a, b, p) * Math.sign(cross(a, b, c))) / (dist(a, b) || 1);
  }));
}
/** The two sides of a polygon cut by a line. (`split` drops what is too thin to see on a sheet 24 units wide, not 1.) */
function halve(poly: readonly V2[], a: V2, b: V2): [V2[], V2[]] {
  const big = ([x, y]: V2): V2 => [x * 24, y * 24];
  const [left, right] = split(poly.map(big), big(a), big(b));
  const small = (side: V2[]) => side.map(([x, y]): V2 => [x / 24, y / 24]);
  return [small(left), small(right)];
}
/** The part two convex polygons share. */
function shared(a: readonly V2[], b: readonly V2[]): V2[] {
  let out = [...a] as V2[];
  const c = middle(b);
  for (const [i, p] of b.entries()) {
    const q = b[(i + 1) % b.length]!;
    if (dist(p, q) < 1e-9 || !out.length) continue;
    const [left, right] = halve(out, p, q);
    out = cross(p, q, c) > 0 ? left : right;
  }
  return out;
}

/** Two pieces that share a crease, the side of the first (1 its front) the second is folded to, and whether they end up flat on each other. */
interface Side {
  i: number;
  j: number;
  edge: Line;
  side: number;
  shut: boolean;
  /** The fold is the other way round at the start. */
  turned: boolean;
}

/** One piece of the sheet between creases. */
interface Piece {
  poly: V2[];
  /** Where it lies after each number of steps. */
  lay: Mat[];
  /** For each step of plain folds: which of its folds carry it. */
  moves: boolean[][];
}
const last = <T>(xs: readonly T[]): T => xs[xs.length - 1]!;

export class Paper {
  private steps: Step[] = [];
  private over = false;

  /**
   * A new square. `back`: the paper's other side is up at the start, as most diagrams ask ("white side up").
   * `diamond`: it is worked on with a corner at the top.
   */
  constructor(private readonly start: { back?: boolean; diamond?: boolean } = {}) {
    if (start.back) this.turn('Start with the back of the paper up');
  }

  /** The model turned over, left for right: on the diagonal that swaps the two sides of the square. */
  private flip = ([x, y]: V2): V2 => (this.start.diamond ? [y, x] : [1 - x, y]);
  /** A place on the model as seen in `step`, in the paper's own frame (its front towards you). */
  private seen = (step: Step, p: V2): V2 => (step.over ? this.flip(p) : p);
  /** A place in the sheet as it lay at the start, in the paper's own frame. */
  private own = (p: V2): V2 => (this.start.back ? this.flip(p) : p);
  private inside = (only: PlainFold['only'], p: Piece) => !only || parts(only).some((part) => depth(part.map(this.own), middle(p.poly)) > -EPS);
  /** The piece a point of the sheet is on. */
  private under(pieces: readonly Piece[], p: V2, note: string): number {
    const i = pieces.findIndex((s) => depth(s.poly, this.own(p)) > EPS);
    if (i < 0) throw new Error(`paper: "${note}" names a point that lies on a crease`);
    return i;
  }

  /** Fold along straight lines, one after the other. */
  fold(note: string, folds: readonly PlainFold[], look: Look = {}): this {
    this.steps.push({ note, look, over: this.over, folds });
    return this;
  }

  /** Fold and open again, leaving the crease. */
  crease(note: string, folds: readonly PlainFold[], look: Look = {}): this {
    this.steps.push({ note, look, over: this.over, folds: folds.flatMap((f): Made[] => [f, { ...f, angle: -(f.angle ?? 180), opens: true }]) });
    return this;
  }

  /** Move several creases at once: a squash, a petal fold, a reverse fold, a wall stood up. */
  reform(note: string, reform: Reform, look: Look = {}): this {
    this.steps.push({ note, look, over: this.over, reform });
    return this;
  }

  /** Turn the model over, left to right. */
  turn(note = 'Turn it over', look: Look = {}): this {
    this.steps.push({ note, look, over: this.over, turn: true });
    this.over = !this.over;
    return this;
  }

  /** Cut the square along every crease, noting where each piece lies after each step. */
  private cut(): Piece[] {
    let pieces: Piece[] = [{ poly: [[0, 0], [1, 0], [1, 1], [0, 1]], lay: [ID], moves: [] }];
    const part = (s: Piece, polys: V2[][]): Piece[] => polys.filter((p) => p.length).map((poly) => ({ poly, lay: [...s.lay], moves: s.moves.map((m) => [...m]) }));
    /** Cut a piece along a line of the sheet, unless the line stops short of it. */
    const along = (s: Piece, line: Line): Piece[] => {
      const halves = halve(s.poly, ...line);
      if (!halves[0].length || !halves[1].length) return [s];
      const edge = halves[0].filter((p) => off(line, p) < EPS);
      const cover = meet(edge.length === 2 ? edge : line, line);
      return cover ? part(s, halves) : [s];
    };
    for (const step of this.steps) {
      for (const s of pieces) {
        s.lay.push(last(s.lay));
        s.moves.push([]);
      }
      if ('folds' in step) {
        for (const [k, f] of step.folds.entries()) {
          const [a, b, to] = [f.from, f.to, f.toward].map((p) => this.seen(step, p)) as [V2, V2, V2];
          const side = Math.sign(cross(a, b, to));
          const turn = hinge([a, b], to, (f.angle ?? 180) * (step.over ? -1 : 1));
          if (f.opens) {
            // The flap goes back where it came from.
            for (const s of pieces) {
              last(s.moves)[k] = last(s.moves)[k - 1]!;
              if (last(s.moves)[k]) s.lay[s.lay.length - 1] = compose(turn, last(s.lay));
            }
            continue;
          }
          pieces = pieces.flatMap((s) => (this.inside(f.only, s) ? part(s, halve(s.poly, put(invert(last(s.lay)), a), put(invert(last(s.lay)), b))) : [s]));
          for (const s of pieces) {
            const goes = this.inside(f.only, s) && Math.sign(cross(a, b, put(last(s.lay), middle(s.poly)))) === side;
            last(s.moves)[k] = goes;
            if (goes) s.lay[s.lay.length - 1] = compose(turn, last(s.lay));
          }
          if (!pieces.some((s) => last(s.moves)[k])) throw new Error(`paper: "${step.note}" folds nothing`);
        }
      } else if ('reform' in step) {
        const { creases = [], folds = [], opens = [] } = step.reform;
        for (const [a, b] of creases) pieces = pieces.flatMap((s) => along(s, [this.own(a), this.own(b)]));
        for (const { from, to, only } of [...folds, ...opens]) {
          const line = [this.seen(step, from), this.seen(step, to)] as const;
          pieces = pieces.flatMap((s) => (this.inside(only, s) ? along(s, [put(invert(last(s.lay)), line[0]), put(invert(last(s.lay)), line[1])]) : [s]));
        }
        this.settle(pieces, step);
      }
    }
    return pieces;
  }

  /** How far the paper is folded along an edge of the sheet, by a list of creases: positive towards its front. */
  private folded(creases: readonly Folded[], edge: Line): number {
    for (const [a, b, angle = 180] of creases) {
      const line = [this.own(a), this.own(b)] as const;
      if (off(line, edge[0]) < EPS && off(line, edge[1]) < EPS && on(line, middle(edge))) return angle * (this.start.back ? -1 : 1);
    }
    return 0;
  }

  /** For every two pieces that share a crease which is folded before or after a step: the side of the first the other one is on, 1 its front. */
  private sides(reform: Reform, pieces: readonly Piece[], was: readonly Mat[], will: readonly Mat[], place: readonly number[]): Side[] {
    const pairs = pieces.flatMap((s, i) => pieces.flatMap((o, j) => {
      const edge = j > i ? meet(s.poly, o.poly) : null;
      return edge ? [{ i, j, edge }] : [];
    }));
    const flat = ({ i, j }: { i: number; j: number }, lay: readonly Mat[]) => compose(invert(lay[i]!), lay[j]!)[8]! < -1 + 1e-6;
    /** How `j` leans on `i` where they are not flat on each other: the sign of the fold between them. */
    const lean = ({ i, j }: { i: number; j: number }, lay: readonly Mat[]) => {
      const z = apply(compose(invert(lay[i]!), lay[j]!), ...middle(pieces[j]!.poly), 0)[2];
      return Math.abs(z) < 1e-5 ? 0 : Math.sign(z);
    };
    // A new fold through both halves of a leg goes round the model, or in between.
    const half = halfway(place, was, will);
    return pairs.flatMap((p) => {
      const { i, j, edge } = p;
      let side = 0;
      if (flat(p, was)) side = Math.sign(place[j]! - place[i]!) * upOf(was[i]!);
      else if (reform.creases) side = Math.sign(this.folded(reform.creases, edge));
      else if (flat(p, will)) {
        const leg = alike(was[i]!, will[i]!) ? j : i;
        side = (place[leg]! > half === !reform.inside ? 1 : -1) * upOf(was[leg]!);
      }
      side ||= lean(p, will) || lean(p, was);
      // Paper sent in between the halves, or round them, turns inside out: the fold that joins its halves ends up the other way round.
      const over = (s: number) => upOf(was[s]!) !== upOf(will[s]!);
      const turned = !reform.creases && place[i]! > half !== place[j]! > half && flat(p, was) && flat(p, will) && over(i) && over(j);
      return side ? [{ ...p, side: turned ? -side : side, shut: flat(p, will), turned }] : [];
    });
  }

  /** Lay every piece where the folded creases put it, working outwards from the one that stays still. */
  private settle(pieces: Piece[], step: Step & { reform: Reform }) {
    const { reform } = step;
    const first = pieces[this.under(pieces, reform.still, step.note)]!;
    const crosses = (lines: readonly Across[] | undefined, edge: Line, s: Piece, o: Piece) =>
      lines?.some(({ from, to, only }) => {
        const mid = put(last(s.lay), middle(edge));
        const line = [this.seen(step, from), this.seen(step, to)] as const;
        return on(line, mid) && off(line, put(last(s.lay), edge[0])) < EPS && this.inside(only, s) && this.inside(only, o);
      });
    /** How far the paper is folded across an edge once the step is done. */
    const bend = (s: Piece, o: Piece, edge: Line): Mat => {
      if (reform.creases) return hinge(edge, middle(o.poly), this.folded(reform.creases, edge));
      if (crosses(reform.folds, edge, s, o)) return hinge(edge, middle(o.poly), 180);
      if (crosses(reform.opens, edge, s, o)) return ID;
      return compose(invert(last(s.lay)), last(o.lay));
    };
    const done = new Map<Piece, Mat>([[first, last(first.lay)]]);
    const queue = [first];
    for (let s = queue.shift(); s; s = queue.shift()) {
      for (const o of pieces) {
        const edge = o === s ? null : meet(s.poly, o.poly);
        if (!edge) continue;
        const lay = compose(done.get(s)!, bend(s, o, edge));
        const known = done.get(o);
        if (!known) {
          done.set(o, lay);
          queue.push(o);
        } else if (!alike(known, lay)) throw new Error(`paper: "${step.note}" would tear: its creases do not close`);
      }
    }
    for (const [s, lay] of done) s.lay[s.lay.length - 1] = lay;
  }

  /** The finished recipe as a sculpture. */
  sculpture(): SculptDef {
    const pieces = this.cut();
    // Corners, shared: a cut in one layer that ends on the edge of another puts a corner there too.
    const points: V2[] = [];
    const id = (p: V2) => {
      const i = points.findIndex((q) => dist(p, q) < 1e-5);
      return i < 0 ? points.push(p) - 1 : i;
    };
    for (const s of pieces) s.poly.forEach(id);
    const loops = pieces.map((s) =>
      s.poly.flatMap((p, i) => {
        const q = s.poly[(i + 1) % s.poly.length]!;
        const between = points.flatMap((r, k) => (dist(r, p) > 1e-5 && dist(r, q) > 1e-5 && dist(p, r) + dist(r, q) < dist(p, q) + 1e-7 ? [k] : []));
        return [id(p), ...between.sort((x, y) => dist(points[x]!, p) - dist(points[y]!, p))];
      }),
    );
    const owner = points.map((_, v) => loops.findIndex((l) => l.includes(v)));
    const name = (i: number) => `v${i}`;
    const lays = (k: number) => pieces.map((s) => s.lay[k]!);
    /** Where each corner is once the pieces lie at `lay`. */
    const corners = (lay: readonly Mat[]) => points.map((p, v) => apply(lay[owner[v]!]!, p[0], p[1], 0));

    /** Each piece's place in the pile, bottom to top. */
    let place = pieces.map(() => 0);
    const steps: SculptStep[] = [];
    let turned = 0;
    let look: Partial<ViewTurn> = this.start.diamond ? { pre: 45 } : {};
    for (const [k, step] of this.steps.entries()) {
      const facing = step.over ? -1 : 1;
      const ops: (SculptOp | SculptShape)[] = [];
      if ('folds' in step) {
        const lay = lays(k);
        for (const [j, f] of step.folds.entries()) {
          const [a, b, to] = [f.from, f.to, f.toward].map((p) => this.seen(step, p)) as [V2, V2, V2];
          const goes = pieces.flatMap((s, i) => (s.moves[k]![j] ? [i] : []));
          const at = corners(lay);
          const carried = [...new Set(goes.flatMap((i) => loops[i]!))];
          // The fold's own line, which keeps still: its two ends are the axis.
          const still = carried.filter((v) => Math.abs(at[v]![2]) < 1e-5 && off([a, b], [at[v]![0], at[v]![1]]) < 1e-5);
          const far = (v: number, w: number) => Math.hypot(at[v]![0] - at[w]![0], at[v]![1] - at[w]![1]);
          let axis = [still[0]!, still[1]!] as const;
          for (const v of still) for (const w of still) if (far(v, w) > far(...axis) + 1e-9) axis = [v, w];
          const angle = (f.angle ?? 180) * facing;
          const was = goes.map((i) => upOf(lay[i]!));
          for (const i of goes) lay[i] = compose(hinge([a, b], to, angle), lay[i]!);
          if (Math.abs(angle) > 90) place = pile(place, goes, angle);
          // A wall stood on edge has no top: where the side that counts as its top is the other one now, its layers count the other way.
          else if (goes.some((i, at) => upOf(lay[i]!) !== was[at])) {
            const mine = goes.map((i) => place[i]!);
            place = place.map((l, i) => (goes.includes(i) ? Math.min(...mine) + Math.max(...mine) - l : l));
          }
          // A flap opened again lifts off the way it came: a sculpture's angle counts from where the flap lies now.
          ops.push({ set: carried.filter((v) => !still.includes(v)).map(name), axis: [name(axis[0]), name(axis[1])], angle: f.opens ? -angle : angle, stack: levels(pieces, lay, place) });
        }
      } else if ('reform' in step) {
        const lift = pieces.map((s) => (step.reform.lift?.(this.own(middle(s.poly))) ?? 1) * facing);
        const held = this.under(pieces, step.reform.still, step.note);
        const way = solve({ pieces, loops, points, was: lays(k), will: lays(k + 1), place, lift, held, free: pieces.map((s) => !!step.reform.loose && (step.reform.loose === true || this.inside(step.reform.loose, s))), sides: this.sides(step.reform, pieces, lays(k), lays(k + 1), place), pivot: step.reform.folds?.[0] && this.seen(step, step.reform.folds[0].from), inside: step.reform.inside });
        place = way.place;
        const spots = (at: readonly V3[]) => Object.fromEntries(way.moving.map((v) => [name(v), [at[v]![0] - 0.5, 0.5 - at[v]![1], at[v]![2]] as const]));
        ops.push({ to: spots(last(way.path)), via: way.path.slice(0, -1).map(spots), stack: levels(pieces, lays(k + 1), place) });
      } else turned += 180;
      look = { ...look, ...step.look.view };
      const view = { ...look, ry: (look.ry ?? 0) + turned };
      const pace = step.look.time ?? ('reform' in step ? 1.5 : undefined);
      steps.push({ note: step.note, ops, ...('reform' in step && { ease: 'inOut' as const }), ...(pace && { time: pace }), view: { ...view, ...framed(corners(lays(k + 1)), view) } });
    }
    return {
      verts: Object.fromEntries(points.map((p, i) => [name(i), p])),
      panels: Object.fromEntries(loops.map((loop, i) => [`p${i}`, loop.map(name)])),
      steps,
    };
  }
}

/** The stretch of edge two outlines share, if they do. A line is an outline of two points. */
function meet(p: readonly V2[], q: readonly V2[]): Line | null {
  for (const [i, a] of p.entries()) {
    const b = p[(i + 1) % p.length]!;
    const len = dist(a, b);
    for (const [j, c] of q.entries()) {
      const d = q[(j + 1) % q.length]!;
      if (off([a, b], c) > EPS || off([a, b], d) > EPS) continue;
      const along = (r: V2) => ((r[0] - a[0]) * (b[0] - a[0]) + (r[1] - a[1]) * (b[1] - a[1])) / len;
      const [lo, hi] = [Math.max(0, Math.min(along(c), along(d))), Math.min(len, Math.max(along(c), along(d)))];
      if (hi - lo < 1e-4) continue;
      const spot = (t: number): V2 => [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len];
      return [spot(lo), spot(hi)];
    }
  }
  return null;
}

// ---- The pile --------------------------------------------------------------------------

/** Which way is up for a piece: 1 when its front's normal is on the pile's upper side, else -1. */
const upOf = (m: Mat) => upright([m[2]!, m[5]!, m[8]!]);

/** A flap laid flat goes over everything (or under it), its own layers turned round. */
function pile(place: readonly number[], goes: readonly number[], angle: number): number[] {
  const mine = goes.map((i) => place[i]!);
  const [lo, hi] = [Math.min(...mine), Math.max(...mine)];
  const [bottom, top] = [Math.min(...place), Math.max(...place)];
  const out = [...place];
  for (const i of goes) out[i] = angle > 0 ? top + 1 + hi - place[i]! : bottom - 1 - (place[i]! - lo);
  return out;
}

/** Every two pieces that lie against each other, and a point where they do, in the first one's own sheet. */
function stacked(pieces: readonly Piece[], lay: readonly Mat[]): [number, number, V2][] {
  const out: [number, number, V2][] = [];
  for (let i = 0; i < pieces.length; i++) {
    const back = invert(lay[i]!);
    for (let j = i + 1; j < pieces.length; j++) {
      const there = pieces[j]!.poly.map(([x, y]) => apply(compose(back, lay[j]!), x, y, 0));
      if (there.some((p) => Math.abs(p[2]) > 1e-4)) continue;
      const both = shared(pieces[i]!.poly, there.map(([x, y]) => [x, y] as V2));
      if (both.length && area(both) > 1e-5) out.push([i, j, middle(both)]);
    }
  }
  return out;
}

/** Each piece's layer: 0 at the bottom, one more than the highest piece it lies on. */
function levels(pieces: readonly Piece[], lay: readonly Mat[], place: readonly number[]): Record<string, number> {
  const pairs = stacked(pieces, lay);
  const level = pieces.map(() => 0);
  for (const i of [...pieces.keys()].sort((a, b) => place[a]! - place[b]!)) {
    for (const [a, b] of pairs) {
      const o = a === i ? b : b === i ? a : -1;
      if (o >= 0 && place[o]! < place[i]!) level[i] = Math.max(level[i]!, level[o]! + 1);
    }
  }
  return Object.fromEntries(level.map((l, i) => [`p${i}`, l]));
}

/** An order for `n` pieces that respects which of each pair is on top; where they disagree, the surest win. */
function sorted(n: number, pairs: readonly { i: number; j: number; firm: number; up: number }[]): number[] {
  const under = Array.from({ length: n }, () => new Map<number, number>());
  for (const { i, j, firm, up } of pairs) if (up) under[up > 0 ? i : j]!.set(up > 0 ? j : i, firm);
  const place = new Array<number>(n).fill(-1);
  for (let k = 0; k < n; k++) {
    let pick = -1;
    let least = Infinity;
    for (let i = 0; i < n; i++) {
      if (place[i]! >= 0) continue;
      const owed = [...under[i]!].reduce((s, [o, w]) => s + (place[o]! < 0 ? w : 0), 0);
      if (owed < least) [pick, least] = [i, owed];
    }
    place[pick] = k;
  }
  return place;
}

// ---- The way between two shapes ----------------------------------------------------------

/** How a piece gets from one place to another at time `t`: it turns about one axis and slides along it. */
function screw(from: Mat, to: Mat, lift: number): (p: V3, t: number) => V3 {
  const m = compose(to, invert(from));
  const cos = Math.max(-1, Math.min(1, (m[0]! + m[4]! + m[8]! - 1) / 2));
  let turn = Math.acos(cos);
  let axis: V3 = [m[7]! - m[5]!, m[2]! - m[6]!, m[3]! - m[1]!];
  if (turn < 1e-6) return (p, t) => [p[0] + m[9]! * t, p[1] + m[10]! * t, p[2] + m[11]! * t];
  // A half turn has no side of its own: its axis is read off the matrix, and the lift says which way round.
  const half = turn > Math.PI - 1e-4;
  if (half) {
    const c = [0, 1, 2].sort((a, b) => m[b * 4]! - m[a * 4]!)[0]!;
    axis = [m[c]!, m[3 + c]!, m[6 + c]!];
    axis[c] = axis[c]! + 1;
  }
  const len = Math.hypot(...axis);
  axis = axis.map((x) => x / len) as V3;
  // The slide along the axis, and a point the turn leaves on it: p = (t + cot(turn / 2) (axis x t)) / 2, t being what is left of the shift.
  const slide = axis[0] * m[9]! + axis[1] * m[10]! + axis[2] * m[11]!;
  const rest = [m[9]! - slide * axis[0], m[10]! - slide * axis[1], m[11]! - slide * axis[2]] as V3;
  const cot = 1 / Math.tan(turn / 2);
  const across: V3 = [axis[1] * rest[2] - axis[2] * rest[1], axis[2] * rest[0] - axis[0] * rest[2], axis[0] * rest[1] - axis[1] * rest[0]];
  const o = [0, 1, 2].map((c) => (rest[c]! + cot * across[c]!) / 2) as V3;
  const end: V3 = [o[0] + axis[0], o[1] + axis[1], o[2] + axis[2]];
  let degrees = (turn * 180) / Math.PI;
  return (p, t) => {
    if (half && Math.abs(axis[2]) < 0.9) {
      const up = apply(about(o, end, 90), ...p)[2] - o[2];
      const flat = up * lift < 0 ? -degrees : degrees;
      const at = apply(about(o, end, flat * t), ...p);
      return [at[0] + axis[0] * slide * t, at[1] + axis[1] * slide * t, at[2] + axis[2] * slide * t];
    }
    const at = apply(about(o, end, degrees * t), ...p);
    return [at[0] + axis[0] * slide * t, at[1] + axis[1] * slide * t, at[2] + axis[2] * slide * t];
  };
}

/** The corners that hold all the others between them, by their places in the list. */
function hull(at: readonly V2[]): number[] {
  const order = [...at.keys()].sort((a, b) => at[a]![0] - at[b]![0] || at[a]![1] - at[b]![1]);
  const half = (ids: readonly number[]) => {
    const out: number[] = [];
    for (const i of ids) {
      while (out.length > 1 && cross(at[out[out.length - 2]!]!, at[out[out.length - 1]!]!, at[i]!) <= EPS) out.pop();
      out.push(i);
    }
    return out.slice(0, -1);
  };
  return [...half(order), ...half([...order].reverse())];
}

const gone = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** How far a fold gapes while the paper is on its way, by how deep it is. */
const GAPE = 0.12;
/** Push corner `q` to at least `gap` on the `way` side of the panel a-b-c, the panel giving way as much. Returns how far it was out. */
function aside(at: V3[], a: number, b: number, c: number, q: number, way: number, gap: number, pinned: ReadonlySet<number>): number {
  const [A, B, C, Q] = [at[a]!, at[b]!, at[c]!, at[q]!];
  const [u, v, w] = [B, C, Q].map((p) => [p[0] - A[0], p[1] - A[1], p[2] - A[2]] as V3) as [V3, V3, V3];
  const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n) || 1e-9;
  const dot = (p: V3, r: V3) => p[0] * r[0] + p[1] * r[1] + p[2] * r[2];
  const short = gap - (way * dot(n, w)) / len;
  if (short <= 0) return 0;
  const [uu, uv, vv, uw, vw] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
  const area = uu * vv - uv * uv || 1e-9;
  const [beta, gamma] = [(vv * uw - uv * vw) / area, (uu * vw - uv * uw) / area];
  const parts = ([[Q, q, 1], [A, a, beta + gamma - 1], [B, b, -beta], [C, c, -gamma]] as const).filter(([, id]) => !pinned.has(id));
  const all = parts.reduce((s, [, , g]) => s + g * g, 0);
  if (all < 1e-9) return 0;
  for (const [p, , g] of parts) for (const k of [0, 1, 2] as const) p[k] += (g * way * short * n[k]) / (len * all);
  return short;
}

/** Moments worked out on the way, and how many of them the sculpture keeps. */
const SAMPLES = 40;
const KEEP = 20;

/** Where the lower half of the layers that move ends and the upper one begins. */
function halfway(place: readonly number[], was: readonly Mat[], will: readonly Mat[]): number {
  const legs = place.filter((_, i) => !alike(was[i]!, will[i]!)).sort((a, b) => a - b);
  return (legs[Math.ceil(legs.length / 2) - 1]! + legs[Math.floor(legs.length / 2)]!) / 2;
}

/** How the paper gets from one shape to the next without stretching, and the order its layers end up in. */
function solve(o: { pieces: readonly Piece[]; loops: readonly number[][]; points: readonly V2[]; was: readonly Mat[]; will: readonly Mat[]; place: readonly number[]; lift: readonly number[]; held: number; free: readonly boolean[]; sides: readonly Side[]; pivot?: V2; inside?: boolean }) {
  const { pieces, loops, points, was, will, place, lift, held, free, sides, pivot, inside } = o;
  // Paper with no crease made in it yet is one stiff sheet, wherever later creases will cut it. Paper that moves aside bends a little, at those same lines.
  const half = halfway(place, was, will);
  const moves = (i: number) => !alike(was[i]!, will[i]!);
  const pressed = new Set((pivot ? stacked(pieces, was) : []).map(([i, j]) => `${i}-${j}`));
  // Which side of the leg the rest of the paper is on: what runs on into one half of it goes with that half, and so does all that lies outside that.
  const flank = pieces.map(() => 0);
  if (pivot) {
    for (const { i, j } of sides) if (moves(i) !== moves(j) && alike(was[i]!, was[j]!)) {
      const [leg, rest] = moves(i) ? [i, j] : [j, i];
      flank[rest] = place[leg]! > half ? 1 : -1;
    }
    const reach = flank.flatMap((f, i) => (f ? [i] : []));
    for (const a of reach) for (const b of pieces.keys()) {
      if (flank[b] || moves(b)) continue;
      const beyond = Math.sign(place[b]! - place[a]!) === flank[a] && pressed.has(a < b ? `${a}-${b}` : `${b}-${a}`);
      if (!beyond && !(alike(was[a]!, was[b]!) && meet(pieces[a]!.poly, pieces[b]!.poly))) continue;
      flank[b] = flank[a]!;
      reach.push(b);
    }
  }
  // A leg or a neck is many layers thick, and each half of it swings as one. Layers of the rest that match corner for corner bend as one.
  /** Whether two layers lie on each other corner for corner. */
  const same = (a: number, b: number) => {
    const [p, q] = [a, b].map((i) => pieces[i]!.poly.map((v) => put(was[i]!, v))) as [V2[], V2[]];
    return p.length === q.length && p.every((v) => q.some((w) => dist(v, w) < 1e-4));
  };
  const glued = (a: number, b: number) =>
    pressed.has(a < b ? `${a}-${b}` : `${b}-${a}`) && (moves(a)
      ? moves(b) && place[a]! > half === place[b]! > half && alike(compose(invert(was[a]!), was[b]!), compose(invert(will[a]!), will[b]!))
      : !moves(b) && !!flank[a] && flank[a] === flank[b] && same(a, b));
  const sheet = pieces.map(() => -1);
  const sheets: number[][] = [];
  for (const i of pieces.keys()) {
    if (sheet[i]! >= 0) continue;
    const mine = [i];
    sheet[i] = sheets.length;
    for (const a of mine) for (const b of pieces.keys()) {
      if (sheet[b]! >= 0) continue;
      const one = !(free[a] && free[b] && alike(was[a]!, will[a]!)) && alike(was[a]!, was[b]!) && alike(will[a]!, will[b]!) && meet(pieces[a]!.poly, pieces[b]!.poly);
      if (!one && !glued(a, b)) continue;
      sheet[b] = sheets.length;
      mine.push(b);
    }
    sheets.push(mine);
  }
  const home = points.map((_, v) => [...new Set(loops.flatMap((l, i) => (l.includes(v) ? [sheet[i]!] : [])))]);
  /** Where the corners of a sheet lie on it, laid out as its first piece is. */
  const spots = sheets.map((mine) => {
    const back = invert(was[mine[0]!]!);
    return new Map(mine.flatMap((i) => loops[i]!.map((v) => [v, put(compose(back, was[i]!), points[v]!)] as const)));
  });
  // What carries a sheet: the corners it shares with others, and its own outermost.
  const frame = spots.map((spot) => {
    const all = [...spot.keys()];
    const outer = hull([...spot.values()]).map((k) => all[k]!);
    return all.filter((v) => home[v]!.length > 1 || outer.includes(v));
  });
  const stays = sheets.map((mine) => mine.includes(held) || (alike(was[mine[0]!]!, will[mine[0]!]!) && !mine.some((i) => free[i])));
  const pinned = new Set(sheets.flatMap((mine, g) => (stays[g] ? mine.flatMap((i) => loops[i]!) : [])));
  const from = points.map((p, v) => apply(was[loops.findIndex((l) => l.includes(v))]!, p[0], p[1], 0));
  const to = points.map((p, v) => apply(will[loops.findIndex((l) => l.includes(v))]!, p[0], p[1], 0));
  // A leg folded up inside, or a neck pulled out, is held by its tip, which swings round the point it folds at. The rest follows.
  const tip = pivot ? points.reduce((best, _, v) => (gone(from[v]!, to[v]!) > gone(from[best]!, to[best]!) ? v : best), 0) : -1;
  if (pivot) pinned.add(tip);
  const swung = (t: number): V3 => {
    const [p, q] = [from[tip]!, to[tip]!].map((c) => [c[0] - pivot![0], c[1] - pivot![1]] as const) as [V2, V2];
    const a = Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]) * t;
    return [pivot![0] + p[0] * Math.cos(a) - p[1] * Math.sin(a), pivot![1] + p[0] * Math.sin(a) + p[1] * Math.cos(a), 0];
  };
  // Every sheet keeps the distances between its corners.
  const rods = new Map<string, readonly [number, number, number]>();
  for (const [g, loop] of frame.entries()) for (const a of loop) for (const b of loop) if (a < b && !(pinned.has(a) && pinned.has(b))) rods.set(`${a}-${b}`, [a, b, dist(spots[g]!.get(a)!, spots[g]!.get(b)!)]);
  const links = [...rods.values()];
  // Paper never passes through its own fold: each sheet stays on its side of the next.
  const far = (i: number, a: number, b: number) => {
    const spot = spots[sheet[i]!]!;
    const edge = [spot.get(a)!, spot.get(b)!] as const;
    const inner = loops[i]!.reduce((best, v) => (off(edge, spot.get(v)!) > off(edge, spot.get(best)!) ? v : best));
    const mine = Math.sign(cross(...edge, spot.get(inner)!));
    const v = frame[sheet[i]!]!.filter((v) => cross(...edge, spot.get(v)!) * mine > EPS).reduce((best, v) => (off(edge, spot.get(v)!) > off(edge, spot.get(best)!) ? v : best));
    return [v, off(edge, spot.get(v)!)] as const;
  };
  const folds = sides.filter((f) => !f.turned && sheet[f.i] !== sheet[f.j]).map(({ i, j, edge, side }) => {
    const [a, b] = edge.map((p) => points.findIndex((q) => dist(p, q) < 1e-5)) as [number, number];
    const [[c, wide], [q, deep]] = [far(i, a, b), far(j, a, b)];
    return { a, b, c, q, way: side * Math.sign(cross(...edge, middle(pieces[i]!.poly))), room: Math.min(wide, deep) };
  });
  // Where each corner would go if its sheets were free: the mean of what they ask for.
  const wish = sheets.map(([i]) => screw(was[i!]!, will[i!]!, lift[i!]!));
  const size = sheets.map((mine) => mine.reduce((sum, i) => sum + area(pieces[i]!.poly), 0));
  const guess = (t: number) =>
    from.map((p, v): V3 => {
      const asked = home[v]!.map((g) => [wish[g]!(p, t), size[g]!] as const);
      const all = asked.reduce((s, [, w]) => s + w, 0);
      return [0, 1, 2].map((c) => asked.reduce((s, [q, w]) => s + q[c]! * w, 0) / all) as V3;
    });
  /** The corners inside a sheet go where it takes them. */
  const carried = points.map((_, v) => (home[v]!.length > 1 || frame[home[v]![0]!]!.includes(v) ? null : frame[home[v]![0]!]!));
  /** Let the paper pull itself back to its true size, its folds the right way round. */
  const settle = (at: V3[], s: number): V3[] => {
    let still = Infinity;
    for (let round = 0; round < 250; round++) {
      // Folds are asked to gape at first; where there is no room for it, not crossing is enough.
      const open = GAPE * Math.sin((Math.PI * s) / SAMPLES) * Math.max(0, 1 - round / 100);
      let worst = 0;
      for (let n = 0; n < links.length; n++) {
        const [a, b, len] = links[round % 2 ? n : links.length - 1 - n]!;
        const [p, q] = [at[a]!, at[b]!];
        const [dx, dy, dz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        const now = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const err = now - len;
        worst = Math.max(worst, Math.abs(err));
        const [wa, wb] = [pinned.has(a) ? 0 : 1, pinned.has(b) ? 0 : 1];
        const pull = err / now / (wa + wb);
        p[0] += dx * pull * wa; p[1] += dy * pull * wa; p[2] += dz * pull * wa;
        q[0] -= dx * pull * wb; q[1] -= dy * pull * wb; q[2] -= dz * pull * wb;
      }
      for (const { a, b, c, q, way, room } of folds) worst = Math.max(worst, aside(at, a, b, c, q, way, room * open, pinned));
      if (worst < 8e-4) break;
      // Once it stops getting better it is as near as this shape comes.
      if (round % 25 === 0 && round > 100) {
        if (worst > still * 0.9) break;
        still = worst;
      }
    }
    return at.map((p, v) => (carried[v] && !pinned.has(v) ? lying(carried[v]!, (u) => spots[home[v]![0]!]!.get(u)!, at, spots[home[v]![0]!]!.get(v)!) : p));
  };
  /** The paper's way from one end, a moment at a time. */
  const walk = (moments: readonly number[]): V3[][] => {
    const start = moments[0] ? to : from;
    const out = [start];
    let at = start;
    let before = start;
    for (const s of moments.slice(1, -1)) {
      const want = guess(s / SAMPLES);
      // Move as the guess moves, lean a little towards it, then settle.
      at = settle(at.map((p, v) => (v === tip ? swung(s / SAMPLES) : pinned.has(v) ? ([...p] as V3) : ([0, 1, 2].map((c) => p[c]! + want[v]![c]! - before[v]![c]! + 0.15 * (before[v]![c]! - p[c]!)) as V3))), s);
      before = want;
      out.push(at);
    }
    return [...out, moments[0] ? from : to];
  };
  const moments = Array.from({ length: SAMPLES + 1 }, (_, s) => s);
  let path = walk(moments);
  if (pivot) {
    // Loose paper can come out bent another way than it has to end, and would snap flat at the last moment. So it is also
    // worked out from the end backwards, and goes over from the one way to the other as it swings.
    const back = walk([...moments].reverse()).reverse();
    path = path.map((at, s) => {
      const t = Math.min(1, Math.max(0, (s / SAMPLES - 0.15) / 0.7));
      const over = t * t * (3 - 2 * t);
      return over === 0 ? at : over === 1 ? back[s]! : settle(at.map((p, v) => p.map((x, c) => x + (back[s]![v]![c]! - x) * over) as V3), s);
    });
  }

  // Just before it closes, the paper shows which layer comes to lie on which.
  const near = path[Math.round(SAMPLES * 0.92)]!;
  const pairs = stacked(pieces, will).map(([i, j, spot]) => {
    const there = apply(compose(invert(will[j]!), will[i]!), spot[0], spot[1], 0);
    const [p, q] = [lying(loops[i]!, (v) => points[v]!, near, spot), lying(loops[j]!, (v) => points[v]!, near, [there[0], there[1]])];
    const up = upOf(will[i]!);
    const m = will[i]!;
    // Two pieces on one fold lie the way it was folded.
    const fold = sides.find((f) => f.shut && f.i === i && f.j === j);
    if (fold) return { i, j, firm: 10, up: -fold.side * up };
    // A leg sent inside ends up between the halves of the model; one that goes outside has them between its own.
    const [a, b] = [alike(was[i]!, m), alike(was[j]!, will[j]!)];
    const [leg, rest] = a ? [j, i] : [i, j];
    if (pivot && a !== b && flank[rest]) {
      const over = inside ? flank[rest]! < 0 : place[leg]! > half;
      return { i, j, firm: 8, up: over === (leg === i) ? 1 : -1 };
    }
    const gap = up * ((p[0] - q[0]) * m[2]! + (p[1] - q[1]) * m[5]! + (p[2] - q[2]) * m[8]!);
    // The halves of a leg stay the way they were, even turned inside out.
    if (pivot && !a && !b && place[i]! > half !== place[j]! > half) return { i, j, firm: 8, up: place[i]! - place[j]! };
    // Layers that moved as one keep their order, turned round if they were turned over.
    const kept = (place[i]! - place[j]!) * up * upOf(was[i]!);
    if (alike(compose(invert(was[i]!), was[j]!), compose(invert(will[i]!), will[j]!))) return { i, j, firm: 5, up: kept };
    return Math.abs(gap) > 0.004 ? { i, j, firm: Math.abs(gap), up: gap } : { i, j, firm: 0.001, up: kept };
  });
  const moving = points.flatMap((_, v) => (path.some((p) => gone(p[v]!, from[v]!) > 1e-4) ? [v] : []));
  return { path: evenly(path, KEEP), moving, place: sorted(pieces.length, pairs) };
}

/** Where a point of a piece is once its corners have moved. `flat` says where they lie on the piece. */
function lying(loop: readonly number[], flat: (v: number) => V2, now: readonly V3[], p: V2): V3 {
  const a = loop[0]!;
  let [b, c, most] = [loop[1]!, loop[2]!, 0];
  for (const i of loop) for (const j of loop) {
    const size = Math.abs(cross(flat(a), flat(i), flat(j)));
    if (size > most) [b, c, most] = [i, j, size];
  }
  const whole = cross(flat(a), flat(b), flat(c));
  const u = cross(flat(a), p, flat(c)) / whole;
  const v = cross(flat(a), flat(b), p) / whole;
  return [0, 1, 2].map((k) => now[a]![k]! + u * (now[b]![k]! - now[a]![k]!) + v * (now[c]![k]! - now[a]![k]!)) as V3;
}

/** `path` again in `n` steps of even length, by how far its fastest corner goes. */
function evenly(path: readonly (readonly V3[])[], n: number): V3[][] {
  const way = [0];
  for (let i = 1; i < path.length; i++) way.push(way[i - 1]! + Math.max(...path[i]!.map((p, v) => gone(p, path[i - 1]![v]!))));
  const all = last(way);
  return Array.from({ length: n }, (_, k) => {
    const want = (all * (k + 1)) / n;
    const found = way.findIndex((g) => g >= want - 1e-12);
    const i = Math.max(1, found < 0 ? path.length - 1 : found);
    const t = (want - way[i - 1]!) / (way[i]! - way[i - 1]! || 1);
    return path[i]!.map((p, v) => p.map((x, c) => path[i - 1]![v]![c]! + (x - path[i - 1]![v]![c]!) * t) as V3);
  });
}

/** How wide a model is shown, and the closest it is brought to get there. */
const FILL = 17;
const CLOSE = 1.6;
/** The shift and scale that keep the model in the middle of its place, at a good size. */
function framed(at: readonly V3[], view: Partial<ViewTurn>): { x: number; y: number; s: number } {
  const box = (s: number) => {
    const m = euler({ rx: 0, ry: 0, rz: 0, ...view, x: 0, y: 0, s }, 12, 12);
    const pts = at.map((p) => apply(m, SHEET.x + SHEET.size * p[0], SHEET.y + SHEET.size * p[1], SHEET.size * p[2]));
    return ([0, 1] as const).map((c) => [Math.min(...pts.map((p) => p[c])), Math.max(...pts.map((p) => p[c]))] as const);
  };
  const [w, h] = box(1).map(([a, b]) => b - a) as [number, number];
  const s = view.s ?? Math.min(CLOSE, Math.max(1, FILL / Math.max(w, h)));
  const [x, y] = box(s).map(([a, b]) => 12 - (a + b) / 2) as [number, number];
  return { x: x + (view.x ?? 0), y: y + (view.y ?? 0), s };
}
