/*
  What the buddy lab's editor does to a model, apart from drawing it: copying a
  definition into plain data it can edit, writing a definition back out as
  TypeScript to paste into models.ts or a model's own file, and keeping drafts in the
  browser so a refresh does not lose work. Nothing here touches the DOM except
  the storage helpers, which cope with storage being unavailable.
*/

import { MODELS } from '../../ui/buddy/models';
import type { Crease, PoseDef, V2 } from '../../ui/buddy/origami';
import type { SculptDef, SculptOp, SculptShape } from '../../ui/buddy/sculpt';
import { isPoseDef } from '../validate';

export type V3 = readonly [number, number, number];

export const isShape = (op: SculptOp | SculptShape): op is SculptShape => 'to' in op;

const round = (x: number, places = 4) => {
  const k = 10 ** places;
  const r = Math.round(x * k) / k;
  return Object.is(r, -0) ? 0 : r;
};

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** A deep copy of plain data. */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/**
 * A plain-data copy of a definition the editor can change freely. A sculpture's region tests
 * (`(u, v) => boolean`) become the list of vertices they pick, which builds the same shape.
 */
export function normalize(def: PoseDef): PoseDef {
  const { sculpt, ...rest } = def;
  // Creases stay ahead of the sculpture, as models.ts writes them.
  const { label, creases, ...others } = plain(rest);
  return { ...(label === undefined ? {} : { label }), creases, ...(sculpt ? { sculpt: normalizeSculpt(sculpt) } : {}), ...others };
}

function normalizeSculpt(s: SculptDef): SculptDef {
  const steps = s.steps.map((st) => ({
    ...st,
    ops: st.ops.map((op): SculptOp | SculptShape => {
      if (isShape(op) || typeof op.set !== 'function') return op;
      const picks = op.set;
      return { ...op, set: Object.entries(s.verts).flatMap(([n, [u, v]]) => (!op.axis.includes(n) && picks(u, v) ? [n] : [])) };
    }),
  }));
  return plain({ ...s, steps });
}

// ---- TypeScript out ------------------------------------------------------------------------

const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
/** A single-quoted string: JSON's escapes (line breaks too), with the quotes swapped. */
const str = (s: string) => `'${JSON.stringify(s).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;

/** Any plain value on one line. Every field that is set is written, so a new one in `PoseDef` can't be lost on the way out. */
function lit(v: unknown): string {
  if (typeof v === 'string') return str(v);
  if (Array.isArray(v)) return `[${v.map(lit).join(', ')}]`;
  if (v && typeof v === 'object') {
    const inner = fields(v).map(([k, x]) => `${key(k)}: ${lit(x)}`);
    return inner.length ? `{ ${inner.join(', ')} }` : '{}';
  }
  return String(v);
}
const fields = (o: object) => Object.entries(o).filter(([, x]) => x !== undefined);

/** `name: {` or `name: [` with one entry to a line. */
const block = (name: string, open: string, rows: string[], close: string) => (rows.length ? [`  ${name}: ${open}`, ...rows.map((r) => `    ${r},`), `  ${close},`] : [`  ${name}: ${open}${close},`]);

/** A sculpture as `const NAME: SculptDef = { ... }`, ready for a model's own file (src/ui/buddy/crane.ts, say). */
export function sculptToTypeScript(constName: string, s: SculptDef): string {
  const lines: string[] = [`export const ${constName}: SculptDef = {`];
  for (const [field, value] of fields(s)) {
    if (field === 'verts' || field === 'panels') lines.push(...block(field, '{', fields(value as object).map(([n, x]) => `${key(n)}: ${lit(x)}`), '}'));
    else if (field === 'steps') {
      lines.push('  steps: [');
      for (const st of s.steps) {
        lines.push('    {');
        for (const [k, x] of fields(st)) {
          if (k === 'ops' && st.ops.length) lines.push('      ops: [', ...st.ops.map((op) => `        ${lit(op)},`), '      ],');
          else lines.push(`      ${key(k)}: ${lit(x)},`);
        }
        lines.push('    },');
      }
      lines.push('  ],');
    } else lines.push(`  ${key(field)}: ${lit(value)},`);
  }
  lines.push('};');
  return lines.join('\n');
}

/** The snippet to paste: a creases model as its `models.ts` entry, a sculpture as its `SculptDef` and the entry that uses it. */
export function toTypeScript(name: string, def: PoseDef): string {
  const lines: string[] = [];
  const constName = name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
  const home = name in MODELS ? 'src/ui/buddy/models.ts' : 'src/lab/models.ts';
  if (def.sculpt) lines.push(`// the model's own file (src/ui/buddy/crane.ts, say)`, sculptToTypeScript(constName, def.sculpt), '');
  lines.push(`// ${home}`);
  lines.push(`${key(name)}: {`);
  for (const [field, value] of fields(def)) {
    if (field === 'sculpt') lines.push(`  sculpt: ${constName},`);
    else if (field === 'creases') lines.push(...block('creases', '[', def.creases.map(lit), ']'));
    else lines.push(`  ${key(field)}: ${lit(value)},`);
  }
  lines.push('},');
  return lines.join('\n');
}

// ---- Drafts kept in the browser ----------------------------------------------------------

const STORE = 'gf-lab-drafts-v1';

export type Drafts = Record<string, PoseDef>;

/** The drafts in stored text that are shaped like models. Anything else in it (cut short, hand-edited, from another version) is dropped. */
export function parseDrafts(text: string | null): Drafts {
  const out: Drafts = {};
  try {
    const raw: unknown = JSON.parse(text ?? '{}');
    if (!raw || typeof raw !== 'object') return out;
    for (const [name, def] of Object.entries(raw)) if (isPoseDef(def)) out[name] = def;
  } catch {
    // Not JSON: no drafts.
  }
  return out;
}

export function loadDrafts(): Drafts {
  try {
    return parseDrafts(localStorage.getItem(STORE));
  } catch {
    return {};
  }
}

export function saveDrafts(drafts: Drafts) {
  try {
    if (Object.keys(drafts).length) localStorage.setItem(STORE, JSON.stringify(drafts));
    else localStorage.removeItem(STORE);
  } catch {
    // Storage blocked or full: the draft still lives in the page.
  }
}

// ---- Small edits ---------------------------------------------------------------------------

export const NEW_CREASE: Crease = { from: [0.5, 0], to: [0.5, 1], toward: [1, 0.5], angle: 90 };

/** A moving-side point across the crease from the one it has: its reflection through the crease's middle, brought in along that line to stay on the sheet. */
export function otherSide({ from, to, toward }: Crease): V2 {
  const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2] as const;
  const d = [mid[0] - toward[0], mid[1] - toward[1]] as const;
  // How far along `d` each side of the sheet lets the point go.
  const room = (i: 0 | 1) => (d[i] > 0 ? (1 - mid[i]) / d[i] : d[i] < 0 ? -mid[i] / d[i] : 1);
  const t = Math.min(1, room(0), room(1));
  return [round(mid[0] + d[0] * t), round(mid[1] + d[1] * t)];
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return [...list];
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x!);
  return out;
}

/** Snap `p` to the nearest of `targets` within `radius` (square units), else to a grid when `grid` is set, else round it. */
export function snap(p: V2, targets: readonly V2[], radius: number, grid = 0): V2 {
  let best: V2 | null = null;
  let d = radius;
  for (const t of targets) {
    const dist = Math.hypot(t[0] - p[0], t[1] - p[1]);
    if (dist < d) [best, d] = [t, dist];
  }
  if (best) return [round(best[0]), round(best[1])];
  if (grid) return [round(Math.round(p[0] / grid) * grid), round(Math.round(p[1] / grid) * grid)];
  return [round(p[0], 3), round(p[1], 3)];
}

export const roundTo = round;
