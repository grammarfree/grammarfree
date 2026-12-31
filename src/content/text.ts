import { dropOverlaps, hashId } from '../core/prompt';
import type { Suggestion } from '../core/types';

/**
 * Plain text of a rich editor with block boundaries and <br> as newlines,
 * plus the text nodes it came from so offsets map back to the DOM.
 */
export interface TextModel {
  text: string;
  nodes: Text[];
  starts: number[];
  boundaries?: number[];
  excluded?: Element[];
}

const BLOCK = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL',
]);
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

export function readEditable(root: Node, skip?: (el: Element) => boolean): TextModel {
  let text = '';
  const nodes: Text[] = [];
  const excluded: Element[] = [];
  const boundaries: number[] = [];
  const starts: number[] = [];
  const breakLine = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  const walk = (parent: Node) => {
    for (let n = parent.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        nodes.push(n as Text);
        starts.push(text.length);
        text += (n as Text).data;
      } else if (n.nodeType === 1) {
        const tag = (n as Element).tagName;
        if (SKIP.has(tag) || skip?.(n as Element)) {
          excluded.push(n as Element);
          boundaries.push(text.length);
          continue;
        }
        if (tag === 'BR') {
          text += '\n';
          continue;
        }
        const block = BLOCK.has(tag);
        if (block) breakLine();
        walk(n);
        if (block) breakLine();
      }
    }
  };
  walk(root);
  return { text, nodes, starts, boundaries, excluded };
}

/** The DOM point for a text offset. End points prefer the end of the previous node. */
export function pointAt(m: TextModel, offset: number, isEnd = false): { node: Text; offset: number } | null {
  let lo = 0;
  let hi = m.nodes.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (m.starts[mid]! <= offset) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (idx === -1) return m.nodes[0] ? { node: m.nodes[0], offset: 0 } : null;
  if (isEnd && idx > 0 && m.starts[idx] === offset) {
    const prev = m.nodes[idx - 1]!;
    if (m.starts[idx - 1]! + prev.data.length === offset) return { node: prev, offset: prev.data.length };
  }
  const node = m.nodes[idx]!;
  return { node, offset: Math.min(offset - m.starts[idx]!, node.data.length) };
}

/** The text nodes under [start, end), each with the part of its data inside the range. */
export function runsIn(m: TextModel, start: number, end: number): { node: Text; start: number; end: number }[] {
  // The last node starting at or before `start`; the newlines between blocks belong to no node.
  let lo = 0;
  let hi = m.nodes.length - 1;
  let i = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (m.starts[mid]! <= start) {
      i = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const out: { node: Text; start: number; end: number }[] = [];
  for (; i < m.nodes.length && m.starts[i]! < end; i++) {
    const node = m.nodes[i]!;
    const from = Math.max(0, start - m.starts[i]!);
    const to = Math.min(node.data.length, end - m.starts[i]!);
    if (to > from) out.push({ node, start: from, end: to });
  }
  return out;
}

/** The text offset of a DOM point (for example a selection boundary). */
export function offsetOf(m: TextModel, node: Node, offset: number): number {
  if (node.nodeType === 3) {
    const i = m.nodes.indexOf(node as Text);
    if (i >= 0) return m.starts[i]! + offset;
  }
  const at = node.ownerDocument!.createRange();
  at.setStart(node, offset);
  for (let i = 0; i < m.nodes.length; i++) {
    if (at.comparePoint(m.nodes[i]!, 0) >= 0) return m.starts[i]!;
  }
  return m.text.length;
}

/** The single span that differs: [start, oldEnd) in `a` became [start, newEnd) in `b`. */
export function changedRange(a: string, b: string) {
  const min = Math.min(a.length, b.length);
  let start = 0;
  while (start < min && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let oldEnd = a.length;
  let newEnd = b.length;
  while (oldEnd > start && newEnd > start && a.charCodeAt(oldEnd - 1) === b.charCodeAt(newEnd - 1)) {
    oldEnd--;
    newEnd--;
  }
  return { start, oldEnd, newEnd };
}

const WORD = /[\p{L}\p{N}'’]/u;

function commonSuffix(a: string, b: string) {
  let n = 0;
  while (n < a.length && n < b.length && a.charCodeAt(a.length - 1 - n) === b.charCodeAt(b.length - 1 - n)) n++;
  return n;
}

/**
 * Carry suggestions across an edit so marks stay on their words while a new
 * check runs: those before the edit stay, those after shift, and any the edit
 * touched (including typing straight onto the end of a word) are dropped.
 */
export function rebase<T extends { start: number; end: number }>(list: T[], oldText: string, newText: string): T[] {
  if (oldText === newText) return list;
  const { start, oldEnd, newEnd } = changedRange(oldText, newText);
  const delta = newEnd - oldEnd;
  // An insertion or deletion next to repeated text could have happened anywhere
  // in that repeat ("cat then " added before "cat then cat" reads as one added
  // after it). Marks inside that window can't be placed, so they are dropped.
  const from = start - commonSuffix(oldText.slice(0, oldEnd), newText.slice(0, newEnd));
  const out: T[] = [];
  for (const s of list) {
    if (s.end < from || (s.end === from && !WORD.test(newText[from] ?? ''))) out.push(s);
    else if (s.start > oldEnd || (s.start === oldEnd && !WORD.test(newText[newEnd - 1] ?? ''))) {
      out.push({ ...s, start: s.start + delta, end: s.end + delta });
    }
  }
  return out;
}

/**
 * The row to open after an edit that replaced [`edit.start`, `edit.end`) and changed the text
 * length by `edit.delta`. `next` was picked beforehand. Ids count occurrences, so removing one
 * of several identical suggestions renumbers the rest and `next.id` can name the wrong row:
 * match by rebased position and content instead. If nothing is there now, take the first row
 * after the edit, else the last row. Null only when there was no `next`.
 */
export function successorAfterEdit<T extends { start: number; original: string }>(
  list: readonly T[],
  next: { start: number; original: string } | null,
  edit: { start: number; end: number; delta: number },
): T | null {
  if (!next) return null;
  const start = next.start >= edit.end ? next.start + edit.delta : next.start;
  return (
    list.find((s) => s.start === start && s.original === next.original) ??
    list.find((s) => s.start >= edit.start) ??
    list[list.length - 1] ??
    null
  );
}

/** Dismissing a suggestion hides every identical one on the page. */
export const dismissKey = (s: Pick<Suggestion, 'category' | 'original' | 'replacements'>) =>
  `${s.category}\u0000${s.original}\u0000${s.replacements[0] ?? ''}`;

/**
 * Local and AI results as one list. The AI wins where they overlap because it
 * sees the whole sentence. Ids are rebuilt from content and occurrence, so they
 * survive edits elsewhere in the text and an open card keeps its suggestion.
 */
export function mergeSuggestions(
  local: Suggestion[],
  ai: Suggestion[],
  dismissed: Set<string>,
  dictionary: string[] = [],
  rulesOff: string[] = [],
): Suggestion[] {
  const dict = new Set(dictionary.map((w) => w.toLowerCase()));
  const overlapsAi = (l: Suggestion) => ai.some((a) => a.start < l.end && l.start < a.end);
  // Turned-off rules go first, so one can't hide another rule's flag on the same words.
  const on = local.filter((l) => !l.rule || !rulesOff.includes(l.rule));
  const all = [...ai, ...dropOverlaps(on).filter((l) => !overlapsAi(l))]
    .filter((s) => !s.remembered)
    .filter((s) => !dismissed.has(dismissKey(s)))
    .filter((s) => !(s.category === 'correctness' && dict.has(s.original.trim().toLowerCase())))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const seen = new Map<string, number>();
  return all.map((s) => {
    const k = dismissKey(s);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return { ...s, id: hashId(s.source, k, n) };
  });
}

/** [start, end) without the spaces at its ends, so an underline stops at the words. All-space spans are kept. */
export function trimSpan(text: string, start: number, end: number): { start: number; end: number } {
  let a = start;
  let b = end;
  while (a < b && /\s/.test(text[a]!)) a++;
  while (b > a && /\s/.test(text[b - 1]!)) b--;
  return a < b ? { start: a, end: b } : { start, end };
}

/** The sentence around [start, end), for synonym and rewrite context. */
export function sentenceAround(text: string, start: number, end: number): string {
  let a = start;
  while (a > 0 && !/[.!?\n]/.test(text[a - 1]!)) a--;
  let b = end;
  while (b < text.length && !/[.!?\n]/.test(text[b]!)) b++;
  return text.slice(a, Math.min(text.length, b + 1)).trim();
}

/**
 * The suggestion a selection points at. For a caret, the one it sits in. For a
 * range, one it selects whole, give or take spaces and punctuation, or one word
 * inside it, as a double-click or a drag over the word does. A selection that
 * reaches past a suggestion into other words points at none, so it can be rewritten.
 */
export function flaggedAt<T extends { start: number; end: number }>(
  list: readonly T[],
  sel: { start: number; end: number },
  text: string,
): T | null {
  if (sel.start === sel.end) return list.find((s) => s.start <= sel.start && sel.start <= s.end) ?? null;
  const word = /[\p{L}\p{N}]/u;
  const oneWord = !/\s/.test(text.slice(sel.start, sel.end).trim());
  return (
    list.find(
      (s) =>
        (sel.start <= s.start && s.end <= sel.end && !word.test(text.slice(sel.start, s.start) + text.slice(s.end, sel.end))) ||
        (oneWord && s.start <= sel.start && sel.end <= s.end),
    ) ?? null
  );
}
