/*
  What the buddy lab's editor does to a model, apart from drawing it: copying a
  definition into plain data it can edit, writing a definition back out as
  TypeScript to paste into models.ts or a model's own file, and keeping drafts in the
  browser so a refresh does not lose work. Nothing here touches the DOM except
  the storage helpers, which cope with storage being unavailable.
*/

import type { Crease, PoseDef, V2, View } from '../../ui/buddy/origami';
import type { SculptDef, SculptOp, SculptShape, SculptStep } from '../../ui/buddy/sculpt';

export type V3 = readonly [number, number, number];

export const isShape = (op: SculptOp | SculptShape): op is SculptShape => 'to' in op;

const round = (x: number, places = 4) => {
  const k = 10 ** places;
  const r = Math.round(x * k) / k;
  return Object.is(r, -0) ? 0 : r;
};

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * A plain-data copy of a definition the editor can change freely. A sculpture's region tests
 * (`(u, v) => boolean`) become the list of vertices they pick, which builds the same shape.
 */
export function normalize(def: PoseDef): PoseDef {
  const copy: PoseDef = JSON.parse(JSON.stringify({ ...def, sculpt: undefined }));
  if (def.sculpt) copy.sculpt = normalizeSculpt(def.sculpt);
  return copy;
}

function normalizeSculpt(s: SculptDef): SculptDef {
  const verts = JSON.parse(JSON.stringify(s.verts)) as Record<string, V2>;
  const steps: SculptStep[] = s.steps.map((st) => ({
    ...JSON.parse(JSON.stringify({ ...st, ops: [] })),
    ops: st.ops.map((op): SculptOp | SculptShape => {
      if (isShape(op)) return JSON.parse(JSON.stringify(op));
      const set =
        typeof op.set === 'function'
          ? Object.entries(verts).flatMap(([n, p]) => (n !== op.axis[0] && n !== op.axis[1] && (op.set as (u: number, v: number) => boolean)(p[0], p[1]) ? [n] : []))
          : [...op.set];
      return JSON.parse(JSON.stringify({ ...op, set }));
    }),
  }));
  return { verts, panels: JSON.parse(JSON.stringify(s.panels)), ...(s.doubled?.length ? { doubled: [...s.doubled] } : {}), steps };
}

// ---- TypeScript out ------------------------------------------------------------------------

const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
const str = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const num = (x: number) => String(round(x));
const pt = (p: readonly number[]) => `[${p.map(num).join(', ')}]`;

function creaseTs(c: Crease): string {
  const parts = [`from: ${pt(c.from)}`, `to: ${pt(c.to)}`, `toward: ${pt(c.toward)}`, `angle: ${num(c.angle)}`];
  if (c.with) parts.push('with: true');
  if (c.only) parts.push(`only: ${typeof c.only === 'string' ? str(c.only) : `[${c.only.map(pt).join(', ')}]`}`);
  if (c.within) parts.push(`within: [${c.within.map(pt).join(', ')}]`);
  if (c.roll) parts.push(`roll: ${num(c.roll)}`);
  if (c.note) parts.push(`note: ${str(c.note)}`);
  return `{ ${parts.join(', ')} }`;
}

const viewTs = (v: Partial<View> & Record<string, unknown>) =>
  `{ ${Object.entries(v)
    .filter(([, x]) => x !== undefined)
    .map(([k, x]) => `${k}: ${typeof x === 'object' && x ? `{ ${Object.entries(x).map(([a, b]) => `${a}: ${typeof b === 'number' ? num(b) : b}`).join(', ')} }` : typeof x === 'number' ? num(x) : String(x)}`)
    .join(', ')} }`;

function opTs(op: SculptOp | SculptShape): string {
  if (isShape(op)) {
    const placed = (at: SculptShape['to']) => `{ ${Object.entries(at).map(([n, p]) => `${key(n)}: ${pt(p)}`).join(', ')} }`;
    const via = op.via ? `, via: [${op.via.map(placed).join(', ')}]` : '';
    const ride = op.ride ? `, ride: { ${Object.entries(op.ride).map(([n, on]) => `${key(n)}: [${on.map(str).join(', ')}]`).join(', ')} }` : '';
    return `{ to: ${placed(op.to)}${op.arc !== undefined ? `, arc: ${num(op.arc)}` : ''}${via}${op.loosen !== undefined ? `, loosen: ${op.loosen}` : ''}${ride} }`;
  }
  const list = (a: readonly string[]) => `[${a.map(str).join(', ')}]`;
  const parts = [`set: ${typeof op.set === 'function' ? '/* region */ []' : list(op.set)}`, `axis: ${list(op.axis)}`, `angle: ${num(op.angle)}`];
  if (op.land) parts.push(`land: { ${'above' in op.land ? `above: ${list(op.land.above)}` : `below: ${list(op.land.below)}`} }`);
  return `{ ${parts.join(', ')} }`;
}

/** A sculpture as `const NAME: SculptDef = { ... }`, ready for a model's own file (src/ui/buddy/crane.ts, say). */
export function sculptToTypeScript(constName: string, s: SculptDef): string {
  const lines: string[] = [`export const ${constName}: SculptDef = {`];
  lines.push('  verts: {');
  for (const [n, p] of Object.entries(s.verts)) lines.push(`    ${key(n)}: ${pt(p)},`);
  lines.push('  },', '  panels: {');
  for (const [n, loop] of Object.entries(s.panels)) lines.push(`    ${key(n)}: [${loop.map(str).join(', ')}],`);
  lines.push('  },');
  if (s.doubled?.length) lines.push(`  doubled: [${s.doubled.map(str).join(', ')}],`);
  lines.push('  steps: [');
  for (const st of s.steps) {
    lines.push('    {', `      note: ${str(st.note)},`);
    if (st.pop) lines.push('      pop: true,');
    if (st.ease !== undefined) lines.push(`      ease: ${typeof st.ease === 'string' ? str(st.ease) : pt(st.ease)},`);
    if (st.bounce !== undefined) lines.push(`      bounce: ${num(st.bounce)},`);
    if (st.time !== undefined) lines.push(`      time: ${num(st.time)},`);
    if (st.view && Object.keys(st.view).length) lines.push(`      view: ${viewTs(st.view as never)},`);
    lines.push('      ops: [');
    for (const op of st.ops) lines.push(`        ${opTs(op)},`);
    lines.push('      ],', '    },');
  }
  lines.push('  ],', '};');
  return lines.join('\n');
}

/** The snippet to paste: a creases model as its `models.ts` entry, a sculpture as its `SculptDef` and the entry that uses it. */
export function toTypeScript(name: string, def: PoseDef): string {
  const lines: string[] = [];
  const constName = `${name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
  if (def.sculpt) lines.push(`// the model's own file (src/ui/buddy/crane.ts, say)`, sculptToTypeScript(constName, def.sculpt), '', `// models.ts`);
  else lines.push(`// models.ts`);
  lines.push(`${key(name)}: {`);
  if (def.label) lines.push(`  label: ${str(def.label)},`);
  if (def.sculpt) lines.push('  creases: [],', `  sculpt: ${constName},`);
  else if (def.creases.length) {
    lines.push('  creases: [');
    for (const c of def.creases) lines.push(`    ${creaseTs(c)},`);
    lines.push('  ],');
  } else lines.push('  creases: [],');
  lines.push(`  view: ${viewTs(def.view as never)},`);
  lines.push(`  pad: ${num(def.pad)},`);
  if (def.flies !== undefined) lines.push(`  flies: ${def.flies},`);
  if (def.faceless) lines.push('  faceless: true,');
  if (def.exit) lines.push('  exit: true,');
  if (def.pace !== undefined) lines.push(`  pace: ${num(def.pace)},`);
  if (def.props?.length) lines.push(`  props: [${def.props.map(str).join(', ')}],`);
  lines.push('},');
  return lines.join('\n');
}

// ---- Drafts kept in the browser ----------------------------------------------------------

const STORE = 'gf-lab-drafts-v1';

export type Drafts = Record<string, PoseDef>;

export function loadDrafts(): Drafts {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    return raw && typeof raw === 'object' ? (raw as Drafts) : {};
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
