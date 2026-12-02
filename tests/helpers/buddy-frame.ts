/*
  Reading a frame of the buddy without a browser. `see` reduces what `describe()` writes to what the eye follows from
  one frame to the next: the colour under every cell of a grid, how dark the shadows make it, the length of line that
  shows, the shadow on the page, and where the face is printed. `apart` says how far two such frames are from each
  other. The fold suites (tests/fold-continuity.test.ts for the lab's scrubbed models, tests/buddy-product.test.ts for
  what the product plays) share it.
*/
import { RIDGE, type Frame } from '../../src/ui/buddy/character';

export type V2 = readonly [number, number];
export type RGB = readonly [number, number, number];

// --- Reading a frame -------------------------------------------------------------------------------------------------

/** Distinct colours for the sides of the paper, so a flip from one to the other is as large a change as it looks. */
export const VARS: Record<string, string> = { '--gf-sticky': '#ffe15a', '--gf-sticky-back': '#e2b931', '--gf-sticky-flip': '#8cc8f2' };
export const PAGE: RGB = [0.96, 0.95, 0.92];
export const CREASE_WIDTH = 0.1;
/** How far the crease colour is from the paper's. */
export const INK = 0.4;

/** Split on the commas that are not inside brackets. */
export function parts(s: string): string[] {
  const out: string[] = [];
  let [depth, from] = [0, 0];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') depth--;
    else if (s[i] === ',' && depth === 0) {
      out.push(s.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(s.slice(from).trim());
  return out;
}

export const colours = new Map<string, RGB>();
/** A CSS colour as the engine writes them: a hex, a `var()` with fallbacks, or a `color-mix` of two colours. */
export function colour(css: string): RGB {
  const key = css.trim();
  const hit = colours.get(key);
  if (hit) return hit;
  let out: RGB;
  if (key.startsWith('#')) {
    const hex = key.length === 4 ? [...key.slice(1)].map((c) => c + c).join('') : key.slice(1);
    out = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as RGB;
  } else if (key.startsWith('var(')) {
    const [name, ...fallback] = parts(key.slice(4, -1));
    out = VARS[name!] ? colour(VARS[name!]!) : colour(fallback.join(','));
  } else if (key.startsWith('color-mix(')) {
    const [, first, second] = parts(key.slice(10, -1));
    const m = /^(.*)\s+([\d.]+)%$/.exec(first!);
    if (!m) throw new Error(`color-mix without a share: ${key}`);
    const [a, b, share] = [colour(m[1]!), colour(second!), Number(m[2]) / 100];
    out = [0, 1, 2].map((i) => a[i]! * share + b[i]! * (1 - share)) as unknown as RGB;
  } else if (key.startsWith('rgb(')) out = [0, 0, 0];
  else throw new Error(`unknown colour: ${key}`);
  colours.set(key, out);
  return out;
}
export const styleOf = (style: string | undefined, prop: string) => new RegExp(`(?:^|;)${prop}:([^;]+)`).exec(style ?? '')?.[1] ?? '';
export const far = (a: RGB, b: RGB) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

/** The loops of a path made of `M`, `L` and `Z`. */
export function loops(d: string | undefined): { points: V2[]; closed: boolean }[] {
  if (!d) return [];
  return d
    .split('M')
    .filter(Boolean)
    .map((run) => ({
      closed: run.endsWith('Z'),
      points: run
        .replace('Z', '')
        .split('L')
        .map((p) => p.split(' ').map(Number) as unknown as V2),
    }));
}

export function inside(x: number, y: number, poly: readonly V2[]) {
  let within = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i]!, poly[j]!];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) within = !within;
  }
  return within;
}

/** One painted frame, reduced to what the eye would follow from one frame to the next. */
export type Seen = {
  /** The colour of the paper under each cell of a grid over the sheet, before shadows. */
  fill: Float32Array;
  /** How dark the shadows of other panels make each cell. */
  dark: Float32Array;
  /** How much crease is drawn, in sheet units of full-width line, and how far its colour stands out from the paper (0..1). */
  crease: number;
  line: number;
  /** The edges of the layers beneath, in sheet units of full-strength line. */
  ridge: number;
  /** As much of that as is drawn where no other panel lies, counted whether or not anything is painted over it. */
  stray: number;
  /** How strongly the note's own soft outline is drawn round a cut sheet (the rim), 0 when it is not. */
  rim: number;
  /** The shadow on the page. */
  ground: number;
  /** The numbers of the rig's transform. */
  rig: number[];
  /** Whether a face is printed anywhere. */
  face: boolean;
  /** While the face shows: the clip of every copy of it that is printed. */
  prints: string[];
};

export const GRID = 64;
export const CELL = 24 / GRID;
export const AREA = CELL * CELL;

export function paint(poly: readonly V2[], each: (cell: number, x: number, y: number) => void) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of poly) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  const [c0, c1] = [Math.max(0, Math.floor(x0 / CELL)), Math.min(GRID - 1, Math.ceil(x1 / CELL))];
  const [r0, r1] = [Math.max(0, Math.floor(y0 / CELL)), Math.min(GRID - 1, Math.ceil(y1 / CELL))];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const [x, y] = [(c + 0.5) * CELL, (r + 0.5) * CELL];
      if (inside(x, y, poly)) each(r * GRID + c, x, y);
    }
  }
}

export type Loop = { points: V2[]; box: [number, number, number, number] };
export const boxed = (points: V2[]): Loop => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return { points, box: [x0, y0, x1, y1] };
};
/**
 * A line this close to the edge of the panel painted over it still shows: it is drawn along that edge, not under the
 * panel. From there it is covered by degrees, and wholly by twice as far in, so a panel seen nearly edge-on (a sliver
 * no wider than its own lines) does not hide every crease under it in the one frame it opens past a threshold.
 */
export const EDGE = 0.12;
/** How much of a line at (x, y) the panel hides: 0 outside it or along its edge, 1 well inside. */
export function buried(x: number, y: number, { points, box }: Loop) {
  if (x < box[0] || y < box[1] || x > box[2] || y > box[3] || !inside(x, y, points)) return 0;
  let near = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = [points[j]!, points[i]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    near = Math.min(near, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
    if (near <= EDGE) return 0;
  }
  return Math.min(1, (near - EDGE) / EDGE);
}
/** The length of the line from `a` to `b` that no panel in `over` (those painted later) covers. */
export function shown(a: V2, b: V2, over: readonly Loop[]) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!over.length || length < 1e-9) return length;
  const count = Math.max(2, Math.ceil(length / 0.4));
  let seen = 0;
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count;
    const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let hidden = 0;
    for (const loop of over) if ((hidden = Math.max(hidden, buried(x, y, loop))) >= 1) break;
    seen += 1 - hidden;
  }
  return (length * seen) / count;
}

/** The strips in a path, each as the line down its middle and how wide it is. */
export function strips(d: string | undefined): { a: V2; b: V2; width: number }[] {
  const mid = (u: V2, v: V2): V2 => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
  return loops(d)
    .filter(({ points: p }) => p.length === 4)
    .map(({ points: p }) => ({ a: mid(p[0]!, p[3]!), b: mid(p[1]!, p[2]!), width: Math.hypot(p[3]![0] - p[0]![0], p[3]![1] - p[0]![1]) }));
}
/** The length of line showing in a path of strips, each weighed by how wide it is against `full`. */
export function showing(lines: ReturnType<typeof strips>, full: number, over: readonly Loop[] = []) {
  let sum = 0;
  for (const { a, b, width } of lines) sum += shown(a, b, over) * (width / full);
  return sum;
}

/**
 * How far outside a panel a point may be and still be on it: a ridge is carried half the reach of the panel's lines
 * past its edge, so that it does not stop short of the seam between two flat neighbours.
 */
export const ON = 0.05;
/**
 * The length of line in a path of strips, weighed as `showing` does, that is on none of `others`. The edge of a layer
 * beneath is drawn on the panel over it, so some other panel lies along all of it.
 */
export function astray(lines: ReturnType<typeof strips>, full: number, others: readonly Loop[]) {
  let sum = 0;
  for (const { a, b, width } of lines) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const count = Math.max(2, Math.ceil(length / ON));
    let bare = 0;
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const within = ({ points, box }: Loop) => x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3] && inside(x, y, points);
      const beside = ({ points, box }: Loop) => {
        if (x < box[0] - ON || y < box[1] - ON || x > box[2] + ON || y > box[3] + ON) return false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [u, v] = [points[j]!, points[i]!];
          const [dx, dy] = [v[0] - u[0], v[1] - u[1]];
          const along = Math.min(1, Math.max(0, ((x - u[0]) * dx + (y - u[1]) * dy) / (dx * dx + dy * dy || 1)));
          if (Math.hypot(x - u[0] - dx * along, y - u[1] - dy * along) <= ON) return true;
        }
        return false;
      };
      if (!others.some(within) && !others.some(beside)) bare++;
    }
    sum += ((length * bare) / count) * (width / full);
  }
  return sum;
}

export function see(f: Frame): Seen {
  const fill = new Float32Array(GRID * GRID * 3);
  const dark = new Float32Array(GRID * GRID);
  for (let i = 0; i < GRID * GRID; i++) fill.set(PAGE, i * 3);
  let [crease, line, ridge, stray, face] = [0, 0, 0, 0, false];
  const prints: string[] = [];
  const slots = Object.keys(f).filter(k => /^s\d+:display$/.test(k)).map(k => Number(k.slice(1, -8))).filter((i) => f[`s${i}:display`] === 'inline');
  const panels = new Map(slots.map((i) => [i, loops(f[`p${i}:d`]).map((l) => boxed(l.points))]));
  for (const i of slots) {
    const paper = colour(styleOf(f[`p${i}:style`], 'fill'));
    for (const { points } of panels.get(i)!) {
      paint(points, (cell) => {
        fill.set(paper, cell * 3);
        dark[cell] = 0;
      });
    }
    if (f[`h${i}:display`] === 'inline') {
      const wide = loops(f[`ha${i}:d`]);
      const opacity = Number(f[`ha${i}:opacity`] ?? 1);
      for (const { points } of loops(f[`k${i}:d`])) {
        paint(points, (cell, x, y) => {
          dark[cell] = wide.some((l) => inside(x, y, l.points)) ? opacity : 0;
        });
      }
    }
    // Lines count only where they show: a crease on a layer folded underneath is not something the eye loses.
    const over = slots.filter((j) => j > i).flatMap((j) => panels.get(j)!);
    for (const { points, closed } of loops(f[`e${i}:d`])) {
      for (let k = 0; k + (closed ? 0 : 1) < points.length; k++) crease += shown(points[k]!, points[(k + 1) % points.length]!, over);
    }
    crease += showing(strips(f[`w${i}:d`]), CREASE_WIDTH, over);
    // The line starts in the paper's own colour and turns into the crease colour, and is not there at all (its
    // opacity is 0) while the sheet lies flat in the note's outline.
    const stroke = styleOf(f[`e${i}:style`], 'stroke');
    const on = Number(styleOf(f[`e${i}:style`], 'opacity') || 1);
    if (stroke && (f[`e${i}:d`] || f[`w${i}:d`])) line = Math.max(line, Math.min(1, far(colour(stroke), paper) / INK) * on);
    const ridges = strips(f[`r${i}:d`]);
    ridge += showing(ridges, RIDGE.width, over) * RIDGE.opacity;
    if (ridges.length) stray += astray(ridges, RIDGE.width, slots.filter((j) => j !== i).flatMap((j) => panels.get(j)!));
    if (f[`f${i}:display`] === 'inline' && Number(f['look:opacity'] ?? 1) > 0.02) {
      face = true;
      prints.push(f[`c${i}:d`] ?? '');
    }
  }
  const ground = f['ground:display'] === 'inline' ? Number(f['ground:opacity']) : 0;
  const rim = f['rim:display'] === 'inline' ? Number(f['rim:opacity'] ?? 1) : 0;
  return { fill, dark, crease, line, ridge, stray, rim, ground, rig: (f['rig:transform'] ?? '').match(/-?[\d.]+/g)!.map(Number), face, prints };
}

// --- Telling a jump from a move -------------------------------------------------------------------------------------

export const SIGNALS = ['fill', 'shadow', 'crease', 'line', 'ridge', 'rim', 'ground', 'rig'] as const;
export type Signal = (typeof SIGNALS)[number];

/** How far two frames are apart, per signal. Fill and shadow are areas of the sheet (of 576) times how far they changed. */
export function apart(a: Seen, b: Seen): Record<Signal, number> {
  let [fill, shadow] = [0, 0];
  for (let i = 0; i < a.fill.length; i++) fill += Math.abs(a.fill[i]! - b.fill[i]!);
  for (let i = 0; i < a.dark.length; i++) shadow += Math.abs(a.dark[i]! - b.dark[i]!);
  return {
    fill: (fill / 3) * AREA,
    shadow: shadow * AREA,
    crease: Math.abs(a.crease - b.crease),
    line: Math.abs(a.line - b.line),
    ridge: Math.abs(a.ridge - b.ridge),
    rim: Math.abs(a.rim - b.rim),
    ground: Math.abs(a.ground - b.ground),
    rig: Math.max(0, ...a.rig.map((v, i) => Math.abs(v - (b.rig[i] ?? 0)))),
  };
}
