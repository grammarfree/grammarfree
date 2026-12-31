/* Fold-only text representation of a sculpture's steps. Geometry stays in the editor. */
import { type SculptDef, type SculptOp, type SculptStep, type StepEase } from '../../ui/buddy/sculpt';
import { STEP_EASES } from '../validate';
import type { ViewTurn } from '../../ui/buddy/mat';

const name = /^[A-Za-z_$][\w$']*$/;
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const viewKeys = ['rx', 'ry', 'rz', 'pre', 'orbit', 'x', 'y', 's'] as const;

/** `out`, or `bezier(x1,y1,x2,y2)` with x1 and x2 in 0..1. */
function parseEase(text: string, line: number, fail: (line: number, message: string) => never): StepEase {
  if ((STEP_EASES as readonly string[]).includes(text)) return text as StepEase;
  const m = /^bezier\(([^()]*)\)$/.exec(text);
  const n = m ? m[1]!.split(',').map((x) => (number.test(x) ? Number(x) : NaN)) : [];
  if (n.length !== 4 || n.some((x) => !Number.isFinite(x)) || n[0]! < 0 || n[0]! > 1 || n[2]! < 0 || n[2]! > 1) {
    return fail(line, `ease must be ${STEP_EASES.join(', ')} or bezier(x1,y1,x2,y2) with x1 and x2 from 0 to 1`);
  }
  return n as unknown as StepEase;
}

export const formatEase = (e: StepEase) => (typeof e === 'string' ? e : `bezier(${e.join(',')})`);

export function compileNotation(text: string, mesh: SculptDef): SculptDef {
  const steps: SculptStep[] = [];
  let step: SculptStep | undefined;
  const fail = (line: number, message: string): never => { throw new Error(`Line ${line}: ${message}`); };
  const names = (raw: string, kind: 'vertex' | 'panel', line: number): string[] => {
    const values = raw.split(',');
    for (const n of values) {
      if (!name.test(n)) fail(line, `Invalid ${kind} name "${n}"`);
      if (!Object.hasOwn(kind === 'vertex' ? mesh.verts : mesh.panels, n)) fail(line, `Unknown ${kind} "${n}"`);
    }
    return values;
  };
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = i + 1, input = raw.trim();
    if (!input || input.startsWith('#')) continue;
    const header = /^step\s+("(?:[^"\\]|\\.)*")((?:\s+\S+)*)$/.exec(input);
    if (header) {
      let note: string;
      try { note = JSON.parse(header[1]!); } catch { fail(line, 'Invalid step name'); }
      step = { note: note!, ops: [] };
      for (const flag of header[2]!.trim().split(/\s+/).filter(Boolean)) {
        const [key, value] = [flag.slice(0, Math.max(0, flag.indexOf('='))), flag.slice(flag.indexOf('=') + 1)];
        if (flag === 'pop' && !step.pop) step.pop = true;
        else if (key === 'ease' && step.ease === undefined) step.ease = parseEase(value, line, fail);
        else if (key === 'bounce' && step.bounce === undefined) {
          const n = Number(value);
          if (!number.test(value) || n < 0 || n > 1) fail(line, 'bounce must be a number from 0 to 1');
          step.bounce = n;
        } else if (key === 'time' && step.time === undefined) {
          const n = Number(value);
          if (!number.test(value) || !(n > 0)) fail(line, 'time must be a number over 0');
          step.time = n;
        } else fail(line, `Invalid step option "${flag}"`);
      }
      steps.push(step);
      continue;
    }
    if (!step) fail(line, 'Expected a step');
    const fold = /^fold\s+(\S+):(\S+)\s+(\S+)\s+move\s+(\S+)(?:\s+(above|below)\s+(\S+))?$/.exec(input);
    if (fold) {
      const a = names(fold[1]!, 'vertex', line)[0]!, b = names(fold[2]!, 'vertex', line)[0]!;
      if (fold[1]!.includes(',') || fold[2]!.includes(',') || a === b) fail(line, 'Axis needs two distinct vertices');
      if (!number.test(fold[3]!) || !Number.isFinite(Number(fold[3]))) fail(line, 'Invalid angle');
      const op: SculptOp = { axis: [a, b], angle: Number(fold[3]), set: names(fold[4]!, 'vertex', line) };
      if (fold[5]) op.land = fold[5] === 'above' ? { above: names(fold[6]!, 'panel', line) } : { below: names(fold[6]!, 'panel', line) };
      (step!.ops as SculptOp[]).push(op);
      continue;
    }
    if (input.startsWith('view ')) {
      if (step!.view) fail(line, 'Duplicate view');
      const view: Partial<ViewTurn> = {};
      for (const field of input.slice(5).trim().split(/\s+/)) {
        const [key, value, extra] = field.split('=');
        if (!key || !viewKeys.includes(key as typeof viewKeys[number]) || value === undefined || extra !== undefined || Object.hasOwn(view, key)) fail(line, `Invalid view field "${field}"`);
        if (key === 'orbit') {
          if (value !== 'true' && value !== 'false') fail(line, 'orbit must be true or false');
          view.orbit = value === 'true';
        } else {
          if (!number.test(value!) || !Number.isFinite(Number(value))) fail(line, `Invalid view value "${value}"`);
          (view as Record<string, number | boolean>)[key!] = Number(value);
        }
      }
      step!.view = view;
      continue;
    }
    fail(line, 'Expected step, fold, or view');
  }
  if (!steps.length) fail(1, 'Expected a step');
  return { ...mesh, steps };
}

/** Returns null when an operation cannot be represented without losing information. */
export function formatNotation(mesh: SculptDef): string | null {
  const lines: string[] = [];
  for (const step of mesh.steps) {
    if (step.ops.some((op) => 'to' in op || typeof op.set === 'function' || !op.set.length || (op.land && !('above' in op.land ? op.land.above : op.land.below).length))) return null;
    const flags = [step.pop ? 'pop' : '', step.ease !== undefined ? `ease=${formatEase(step.ease)}` : '', step.bounce !== undefined ? `bounce=${step.bounce}` : '', step.time !== undefined ? `time=${step.time}` : ''].filter(Boolean);
    lines.push(`step ${JSON.stringify(step.note)}${flags.map((f) => ` ${f}`).join('')}`);
    for (const item of step.ops) {
      const op = item as SculptOp & { set: readonly string[] };
      const land = op.land ? ('above' in op.land ? ` above ${op.land.above.join(',')}` : ` below ${op.land.below.join(',')}`) : '';
      lines.push(`  fold ${op.axis.join(':')} ${op.angle > 0 ? '+' : ''}${op.angle} move ${op.set.join(',')}${land}`);
    }
    if (step.view) {
      const fields = Object.entries(step.view).filter(([, value]) => value !== undefined);
      if (fields.length) lines.push(`  view ${fields.map(([k, v]) => `${k}=${v}`).join(' ')}`);
    }
  }
  return lines.join('\n');
}

// ---- Highlighting ---------------------------------------------------------------------------

export type TokenKind = 'kw' | 'str' | 'vertex' | 'panel' | 'num' | 'key' | 'val' | 'punct' | 'comment' | 'space' | 'bad';
export interface Token { text: string; kind: TokenKind }

const KEYWORDS = new Set(['step', 'fold', 'view', 'move', 'above', 'below', 'pop']);

/** One line of notation as classified pieces that join back to the line exactly. Never throws: unknown text is `bad`. */
export function tokenizeLine(line: string): Token[] {
  const out: Token[] = [];
  const push = (text: string, kind: TokenKind) => text && out.push({ text, kind });
  const trimmed = line.trimStart();
  push(line.slice(0, line.length - trimmed.length), 'space');
  if (!trimmed) return out;
  if (trimmed.startsWith('#')) return push(trimmed, 'comment'), out;
  const head = /^[A-Za-z]+/.exec(trimmed)?.[0] ?? '';
  const kind = head === 'step' || head === 'fold' || head === 'view' ? head : '';
  if (!kind) return push(trimmed, 'bad'), out;
  push(head, 'kw');
  // Words (names, numbers, key=value) between strings and spaces; `mode` says what a bare name is here.
  let mode: 'vertex' | 'panel' | 'plain' = 'vertex';
  const re = /("(?:[^"\\]|\\.)*"?)|(\s+)|([A-Za-z_$][\w$']*)(=?)|([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)|([:,()=])|(.)/gi;
  const rest = trimmed.slice(head.length);
  let axisDone = false;
  for (const m of rest.matchAll(re)) {
    if (m[1]) push(m[1], 'str');
    else if (m[2]) push(m[2], 'space');
    else if (m[3] !== undefined) {
      const word = m[3];
      if (m[4]) {
        push(word, kind === 'view' || kind === 'step' ? 'key' : 'bad');
        push('=', 'punct');
      } else if (KEYWORDS.has(word) && (kind !== 'fold' || axisDone)) {
        push(word, 'kw');
        if (word === 'move') mode = 'vertex';
        else if (word === 'above' || word === 'below') mode = 'panel';
      } else if (kind === 'fold') push(word, mode === 'panel' ? 'panel' : 'vertex');
      else push(word, /^(?:true|false|crease|settle|linear|in|out|inOut|pop|bezier)$/.test(word) ? 'val' : 'bad');
    } else if (m[5]) {
      push(m[5], 'num');
      if (kind === 'fold') axisDone = true;
    } else if (m[6]) push(m[6], 'punct');
    else push(m[7]!, 'bad');
  }
  return out;
}

/** The 1-based line each step starts on, in order. */
export function stepStarts(text: string): number[] {
  return text.split(/\r?\n/).flatMap((l, i) => (/^\s*step\b/.test(l) ? [i + 1] : []));
}

/** Which step (0-based) a 1-based line belongs to, and the lines that step covers (inclusive); null before the first step. */
export function stepAtLine(text: string, line: number): { index: number; from: number; to: number } | null {
  const starts = stepStarts(text);
  const total = text.split(/\r?\n/).length;
  let index = -1;
  for (const [i, s] of starts.entries()) if (s <= line) index = i;
  if (index < 0) return null;
  return { index, from: starts[index]!, to: (starts[index + 1] ?? total + 1) - 1 };
}

/** Lines [from, from + len) of `text`, 1-based `from`, joined with newlines. */
export function sliceLines(text: string, from: number, len: number): string {
  return text.split(/\r?\n/).slice(from - 1, from - 1 + len).join('\n');
}

/** `text` with `len` lines starting at 1-based line `from` replaced by `replacement`. */
export function replaceLines(text: string, from: number, len: number, replacement: string): string {
  const lines = text.split(/\r?\n/);
  return [...lines.slice(0, from - 1), ...replacement.split(/\r?\n/), ...lines.slice(from - 1 + len)].join('\n');
}

/** The text of step `index`: its `step` line and the lines under it, up to the next step. Null when there is no such step. */
export function stepText(text: string, index: number): string | null {
  const range = stepRange(text, index);
  return range ? text.split(/\r?\n/).slice(range[0], range[1]).join('\n') : null;
}

/** `text` with step `index` replaced by `replacement` (the other steps are untouched). */
export function replaceStepText(text: string, index: number, replacement: string): string {
  const range = stepRange(text, index);
  if (!range) return text;
  const lines = text.split(/\r?\n/);
  return [...lines.slice(0, range[0]), ...replacement.split(/\r?\n/), ...lines.slice(range[1])].join('\n');
}

/** Zero-based [start, end) line indexes of step `index`. */
function stepRange(text: string, index: number): [number, number] | null {
  const starts = stepStarts(text);
  const from = starts[index];
  if (from === undefined) return null;
  return [from - 1, (starts[index + 1] ?? text.split(/\r?\n/).length + 1) - 1];
}
