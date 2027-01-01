import type { Category, Suggestion } from '../types';
import { hashId } from '../prompt';

/** Harper's `lint_kind()` strings (harper.js LintKind), each mapped explicitly. */
const KIND_CATEGORY: Record<string, Category> = {
  Spelling: 'correctness',
  Capitalization: 'correctness',
  Punctuation: 'correctness',
  Agreement: 'correctness',
  Grammar: 'correctness',
  Typo: 'correctness',
  Miscellaneous: 'correctness',
  BoundaryError: 'correctness',
  Eggcorn: 'correctness',
  Malapropism: 'correctness',
  Nonstandard: 'correctness',
  Formatting: 'correctness',
  Regionalism: 'correctness',
  Usage: 'correctness',
  WordOrder: 'correctness',
  Redundancy: 'clarity',
  Repetition: 'clarity',
  Readability: 'clarity',
  Style: 'clarity',
  WordChoice: 'clarity',
  Enhancement: 'engagement',
};

const KIND_TITLE: Record<string, string> = {
  Spelling: 'Fix the spelling',
  Capitalization: 'Fix capitalization',
  Punctuation: 'Fix the punctuation',
  Agreement: 'Fix the agreement',
  Grammar: 'Fix the grammar',
  Typo: 'Fix the typo',
  BoundaryError: 'Fix the word spacing',
  Eggcorn: 'Fix the phrase',
  Malapropism: 'Fix the word',
  Nonstandard: 'Use standard wording',
  Formatting: 'Fix the formatting',
  Regionalism: 'Check the regional spelling',
  Usage: 'Fix the usage',
  WordOrder: 'Fix the word order',
  Redundancy: 'Remove the redundancy',
  Repetition: 'Remove the repeated word',
  Readability: 'Improve readability',
  Style: 'Improve the style',
  WordChoice: 'Choose a better word',
  Enhancement: 'Enhance the wording',
  Miscellaneous: 'Fix this issue',
};

/** How many times an unknown word must appear before the card offers to learn it. */
export const REPEAT_OFFER = 2;

/** Harper's kinds that flag an unknown word, where a name or jargon term can be a false positive. */
const WORD_KINDS = new Set(['Spelling', 'Typo']);

/**
 * Proper nouns and product words Harper doesn't know: Capitalised mid-sentence,
 * CamelCase, ALLCAPS, or with digits. A sentence-start word is left alone because
 * its capital says nothing.
 */
export function looksLikeName(text: string, start: number, word: string): boolean {
  if (!/^[\p{L}\p{N}'’-]+$/u.test(word)) return false;
  if (/\d/.test(word) || /^\p{Lu}{2,}s?$/u.test(word)) return true;
  if (/\p{Ll}\p{Lu}/u.test(word)) return true; // camelCase, iPhone, McDonald
  if (!/^\p{Lu}/u.test(word)) return false;
  const before = text.slice(0, start).replace(/[\s"'“‘(\[]+$/u, '');
  return before.length > 0 && !/[.!?:\n]$/.test(before) && !/\n/.test(text.slice(before.length, start));
}

export function categoryForKind(kind: string): Category {
  return KIND_CATEGORY[kind] ?? 'correctness';
}

/** The label Harper's own plugin shows for a kind. */
export function labelForKind(kind: string): string {
  return kind.replace(/([a-z])([A-Z])/g, '$1 $2');
}

export type LintLook = 'spelling' | 'grammar' | 'punctuation' | 'capitalization' | 'repetition' | 'style' | 'regional';
/** Everything that picks an underline treatment: Harper's looks plus names and the two AI writing helpers. */
export type Look = LintLook | 'name' | 'fact' | 'ai-tell';
const LOOK: Record<string, LintLook> = {
  Spelling: 'spelling', Typo: 'spelling', Eggcorn: 'spelling', Malapropism: 'spelling',
  Grammar: 'grammar', Agreement: 'grammar', Usage: 'grammar', WordOrder: 'grammar', Nonstandard: 'grammar', Miscellaneous: 'grammar',
  Punctuation: 'punctuation', Formatting: 'punctuation', BoundaryError: 'punctuation',
  Capitalization: 'capitalization',
  Repetition: 'repetition', Redundancy: 'repetition',
  Style: 'style', Readability: 'style', WordChoice: 'style', Enhancement: 'style',
  Regionalism: 'regional',
};
/** Which underline treatment a Harper kind gets on the page (content.css `data-look`). */
export const lookForKind = (kind: string): LintLook => LOOK[kind] ?? 'grammar';

/** The underline treatment for any suggestion; undefined falls back to its category's colour and stroke. */
export function lookOf(s: Pick<Suggestion, 'lint' | 'kind' | 'name'>): Look | undefined {
  if (s.kind) return s.kind;
  if (s.name) return 'name';
  return s.lint ? lookForKind(s.lint) : undefined;
}

/** Whether the flag is an unknown word (a possible name or term) rather than a plain grammar issue. */
export const isUnknownWord = (s: Pick<Suggestion, 'source' | 'lint'>) => s.source === 'local' && !!s.lint && WORD_KINDS.has(s.lint);

/** Two neighbouring letters the other way round. */
function isSwap(word: string, fix: string): boolean {
  let i = 0;
  while (i < word.length && word[i] === fix[i]) i++;
  return word.length === fix.length && i + 1 < word.length && word[i] === fix[i + 1] && word[i + 1] === fix[i] && word.slice(i + 2) === fix.slice(i + 2);
}

/**
 * One common typing slip: neighbours swapped, a doubled letter added or dropped, one vowel for another, or (in a
 * word of six letters or more; shorter ones are too often another word) a letter left out.
 */
function isSlip(word: string, fix: string): boolean {
  if (word === fix) return false;
  let i = 0;
  while (i < word.length && word[i] === fix[i]) i++;
  if (fix.length === word.length + 1) return word.length >= 6 && /\p{L}/u.test(fix[i]!) && word.slice(i) === fix.slice(i + 1);
  if (word.length === fix.length + 1) return word[i] === word[i - 1] && word.slice(i + 1) === fix.slice(i);
  if (word.length !== fix.length) return false;
  if (isSwap(word, fix)) return true;
  return /[aeiou]/i.test(word[i]!) && /[aeiou]/i.test(fix[i]!) && word.slice(i + 1) === fix.slice(i + 1);
}

/**
 * Whether the first replacement is safe to apply unasked (Fix all). It is when it is the only one. An unknown
 * word with several is clear only if it has five letters or more and the first candidate alone is one slip away.
 * A candidate that splits an unknown word ("adress" to "a dress") is never clear. An unknown word that starts with
 * a capital may be a name Harper doesn't know ("Yusuf" to "Usu"), so even an only candidate must be two neighbouring
 * letters swapped ("Teh" to "The"); "Definately" at the start of a sentence is left for the writer. None of this
 * is asked of an AI correction, which was made with the sentence in view.
 */
export function isClearFix(s: Pick<Suggestion, 'source' | 'lint' | 'original' | 'replacements'>): boolean {
  const [first, ...rest] = s.replacements;
  if (first === undefined) return false;
  if (!isUnknownWord(s)) return !rest.length;
  if (/\s/.test(first)) return false;
  if (/^\p{Lu}/u.test(s.original) && !isSwap(s.original, first)) return false;
  return !rest.length || (s.original.length >= 5 && isSlip(s.original, first) && !rest.some((r) => isSlip(s.original, r)));
}

export function titleForKind(kind: string): string {
  return KIND_TITLE[kind] ?? 'Fix this issue';
}

/** Rule ids that don't read well split into words. */
const RULE_NAMES: Record<string, string> = { SpellCheck: 'Spelling', AnA: 'A or an', ToTo: 'Doubled “to”', The: 'Misspelled “the”' };

/** A name for a Harper rule: "SentenceCapitalization" reads as "Sentence capitalization". */
export function ruleName(rule: string): string {
  if (RULE_NAMES[rule]) return RULE_NAMES[rule];
  const words = rule.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');
  return words.map((w, i) => (i && /^[A-Z][a-z0-9]*$|^A$/.test(w) ? w.toLowerCase() : w)).join(' ');
}

/** Harper's description of a rule as plain text, or '' when it only says the rule groups others. */
export function plainDescription(text: string): string {
  if (/^A collection of linters/i.test(text)) return '';
  return stripMarkdown(text.replace(/`([^`]+)`/g, '“$1”'));
}

export function stripMarkdown(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Maps Unicode scalar-value indices to UTF-16 offsets (`out[i]` for scalar i).
 * Verified against harper.js 3.0.0: its JS bindings already return UTF-16 spans,
 * so the live path uses `spanUnit: 'utf16'`; this is kept for scalar-based spans.
 */
export function charOffsets(text: string): number[] {
  const out: number[] = [];
  let u = 0;
  for (const ch of text) {
    out.push(u);
    u += ch.length;
  }
  out.push(u);
  return out;
}

export type RawSuggestion =
  | { kind: 'replace'; text: string }
  | { kind: 'remove' }
  | { kind: 'insertAfter'; text: string };

export interface RawLint {
  /** Span in the unit given to `mapLints` (UTF-16 by default). */
  start: number;
  end: number;
  kind: string;
  message: string;
  suggestions: RawSuggestion[];
  /** The Harper rule that raised it. */
  rule?: string;
}

const MAX_REPLACEMENTS = 3;

export type SpanUnit = 'utf16' | 'scalar';

export function mapLint(text: string, lint: RawLint, offsets: number[] | null): Suggestion | null {
  const start = offsets ? offsets[lint.start] : lint.start;
  const end = offsets ? offsets[lint.end] : lint.end;
  if (start === undefined || end === undefined || end < start || end > text.length) return null;
  const original = text.slice(start, end);
  const seen = new Set<string>();
  const replacements: string[] = [];
  for (const s of lint.suggestions) {
    const r = s.kind === 'replace' ? s.text : s.kind === 'remove' ? '' : original + s.text;
    if (r === original || seen.has(r)) continue;
    seen.add(r);
    replacements.push(r);
    if (replacements.length === MAX_REPLACEMENTS) break;
  }
  return {
    id: hashId('local', start, original, replacements[0] ?? ''),
    start,
    end,
    original,
    replacements,
    title: titleForKind(lint.kind),
    explanation: stripMarkdown(lint.message),
    category: categoryForKind(lint.kind),
    source: 'local',
    lint: lint.kind,
    ...(lint.rule ? { rule: lint.rule } : {}),
  };
}

export function mapLints(text: string, lints: RawLint[], spanUnit: SpanUnit = 'utf16'): Suggestion[] {
  const offsets = spanUnit === 'scalar' ? charOffsets(text) : null;
  const out: Suggestion[] = [];
  const names: Suggestion[] = [];
  for (const l of lints) {
    const s = mapLint(text, l, offsets);
    if (!s) continue;
    // Unknown names and product words are usually right, so a single one is left alone. Used again, it is
    // worth asking about once; the dictionary is how a name stops being asked about.
    if (WORD_KINDS.has(l.kind) && looksLikeName(text, s.start, s.original)) names.push(s);
    else out.push(s);
  }
  const count = (list: Suggestion[]) => {
    const m = new Map<string, number>();
    for (const s of list) m.set(s.original.toLowerCase(), (m.get(s.original.toLowerCase()) ?? 0) + 1);
    return m;
  };
  const nameCounts = count(names);
  for (const s of names) {
    const n = nameCounts.get(s.original.toLowerCase())!;
    if (n < REPEAT_OFFER) continue;
    out.push({
      ...s,
      replacements: [],
      title: 'Is this a name?',
      explanation: `Harper doesn't know ${s.original}, and you've used it ${n} times. If it's a name or a term of yours, add it to your dictionary and it won't be flagged again.`,
      name: true,
      repeats: n,
      id: hashId('local', s.start, s.original, 'name'),
    });
  }
  const counts = count(out.filter((s) => s.lint && WORD_KINDS.has(s.lint) && !s.name));
  for (const s of out) {
    const n = counts.get(s.original.toLowerCase());
    if (s.lint && WORD_KINDS.has(s.lint) && !s.name && n && n >= REPEAT_OFFER) s.repeats = n;
  }
  return out.sort((a, b) => a.start - b.start);
}
