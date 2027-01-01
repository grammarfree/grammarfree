/**
 * Writing styles: the schema, the built-in set, validation, import and export,
 * and the prompt fragment a style adds to rewrites and drafts.
 *
 * Settings keep only the user's own styles (Settings.styles). Built-ins live
 * here, so a new build can improve them without a migration, and they can't be
 * edited, only duplicated.
 */
import type { Goals, Settings, StyleLength, StyleTone, WritingStyle } from './types';

export const STYLE_TONES: StyleTone[] = ['neutral', 'warm', 'confident', 'direct', 'playful', 'diplomatic'];
export const STYLE_FORMALITY: Goals['formality'][] = ['informal', 'neutral', 'formal'];
export const STYLE_LENGTHS: StyleLength[] = ['concise', 'balanced', 'detailed'];

export const TONE_LABEL: Record<StyleTone, string> = {
  neutral: 'Neutral',
  warm: 'Warm',
  confident: 'Confident',
  direct: 'Direct',
  playful: 'Playful',
  diplomatic: 'Diplomatic',
};
export const FORMALITY_LABEL: Record<Goals['formality'], string> = { informal: 'Informal', neutral: 'Neutral', formal: 'Formal' };
export const LENGTH_LABEL: Record<StyleLength, string> = { concise: 'Concise', balanced: 'Balanced', detailed: 'Detailed' };

/** Field limits, also used by the editor's inputs. */
export const STYLE_LIMITS = {
  name: 60,
  description: 160,
  audience: 120,
  goal: 120,
  example: 2000,
  instructions: 1000,
  /** Own styles a user can keep. */
  count: 50,
} as const;

export const BUILTIN_PREFIX = 'builtin:';
export const isBuiltIn = (id: string) => id.startsWith(BUILTIN_PREFIX);

const base: Omit<WritingStyle, 'id' | 'name' | 'description'> = {
  tone: 'neutral',
  formality: 'neutral',
  length: 'balanced',
  audience: '',
  goal: '',
  example: '',
  instructions: '',
};

export const BUILTIN_STYLES: readonly WritingStyle[] = [
  {
    ...base,
    id: 'builtin:professional',
    name: 'Professional',
    description: 'Clear, confident and polite, for work email and documents.',
    tone: 'confident',
    formality: 'formal',
    length: 'concise',
    audience: 'Colleagues and clients',
    goal: 'Be understood quickly and taken seriously',
    instructions: 'Lead with the point. Prefer active voice. No slang or emoji.',
  },
  {
    ...base,
    id: 'builtin:friendly',
    name: 'Friendly',
    description: 'Warm and relaxed, like a note to someone you like.',
    tone: 'warm',
    formality: 'informal',
    audience: 'Friends and close colleagues',
    goal: 'Sound approachable',
    instructions: 'Use contractions and plain words. Keep it kind, not gushing.',
  },
  {
    ...base,
    id: 'builtin:plain',
    name: 'Plain and brief',
    description: 'Short sentences and everyday words. Cuts every spare word.',
    tone: 'direct',
    length: 'concise',
    audience: 'Busy readers',
    goal: 'Say it in as few words as possible',
    instructions: 'Use short sentences and common words. Remove filler, hedging and repetition.',
  },
  {
    ...base,
    id: 'builtin:academic',
    name: 'Academic',
    description: 'Precise and measured, for papers and reports.',
    formality: 'formal',
    length: 'detailed',
    audience: 'Researchers and specialists',
    goal: 'Make a careful, well-supported argument',
    instructions: 'Be precise. Qualify claims where the evidence is limited. Avoid contractions.',
  },
  {
    ...base,
    id: 'builtin:diplomatic',
    name: 'Diplomatic',
    description: 'Tactful and constructive, for feedback and hard messages.',
    tone: 'diplomatic',
    audience: 'Someone who may not like the message',
    goal: 'Be honest without putting the reader on the defensive',
    instructions: 'Acknowledge the other side. Focus on the issue, not the person. Suggest a next step.',
  },
];

/** Built-ins first, then the user's own, in their order. */
export const allStyles = (s: Pick<Settings, 'styles'>): WritingStyle[] => [...BUILTIN_STYLES, ...s.styles];

export const findStyle = (s: Pick<Settings, 'styles'>, id: string | null | undefined): WritingStyle | undefined =>
  id ? allStyles(s).find((x) => x.id === id) : undefined;

/** The style that applies on a host: the site's own, else the active one. Unknown ids count as none. */
export function styleForHost(s: Pick<Settings, 'styles' | 'activeStyle' | 'siteStyles'>, host: string): WritingStyle | undefined {
  return findStyle(s, s.siteStyles[host]) ?? findStyle(s, s.activeStyle);
}

export const newStyleId = () => `style:${crypto.randomUUID().slice(0, 8)}`;

export const blankStyle = (): WritingStyle => ({ ...base, id: newStyleId(), name: 'New style', description: '' });

/** A name not already taken, by adding a number: "Professional 2". */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const stem = name.replace(/ \d+$/, '');
  for (let n = 2; ; n++) {
    // Shorten the stem, not the number, so a long name still gets a free one.
    const suffix = ` ${n}`;
    const next = `${stem.slice(0, STYLE_LIMITS.name - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** An editable copy with a new id and a free name. */
export function duplicateStyle(style: WritingStyle, existing: WritingStyle[]): WritingStyle {
  // " copy" and a number fit in the limit too: a style with a longer name is dropped on the next load.
  const stem = style.name.slice(0, STYLE_LIMITS.name - ' copy 99'.length).trimEnd();
  return { ...style, id: newStyleId(), name: freeName(`${stem} copy`, existing.map((s) => s.name)) };
}

// ---- Validation ----------------------------------------------------------------------

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const TEXT_FIELDS = ['description', 'audience', 'goal', 'example', 'instructions'] as const;

/**
 * Check one style from storage or a file. Missing optional fields take their
 * defaults; anything wrong gets a sentence a person can act on. `label` says
 * which style, e.g. "Style 2".
 */
export function validateStyle(raw: unknown, label = 'This style'): Checked<WritingStyle> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: `${label} isn't a style object.` };
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) return { ok: false, error: `${label} needs a name.` };
  if (name.length > STYLE_LIMITS.name) return { ok: false, error: `${label}'s name is longer than ${STYLE_LIMITS.name} characters.` };
  const out: WritingStyle = { ...base, id: '', name, description: '' };
  for (const f of TEXT_FIELDS) {
    const v = r[f];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string') return { ok: false, error: `${label} (${name}): “${f}” should be text.` };
    if (v.length > STYLE_LIMITS[f]) return { ok: false, error: `${label} (${name}): “${f}” is longer than ${STYLE_LIMITS[f]} characters.` };
    out[f] = v.trim();
  }
  const pick = <K extends 'tone' | 'formality' | 'length'>(key: K, allowed: readonly WritingStyle[K][]): string | null => {
    const v = r[key];
    if (v === undefined || v === null) return null;
    if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) {
      out[key] = v as WritingStyle[K];
      return null;
    }
    return `${label} (${name}): “${key}” should be one of ${allowed.join(', ')}.`;
  };
  const bad = pick('tone', STYLE_TONES) ?? pick('formality', STYLE_FORMALITY) ?? pick('length', STYLE_LENGTHS);
  if (bad) return { ok: false, error: bad };
  out.id = typeof r.id === 'string' && /^style:[\w-]{1,40}$/.test(r.id) ? r.id : newStyleId();
  return { ok: true, value: out };
}

/**
 * Keep the valid styles of a stored list, dropping the rest. Storage is ours, so
 * nothing here is shown to the user; a damaged entry just goes.
 */
export function cleanStoredStyles(raw: unknown): WritingStyle[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WritingStyle[] = [];
  for (const item of raw) {
    const c = validateStyle(item);
    if (!c.ok) continue;
    let style = c.value;
    if (seen.has(style.id)) style = { ...style, id: newStyleId() };
    seen.add(style.id);
    out.push(style);
    if (out.length >= STYLE_LIMITS.count) break;
  }
  return out;
}

// ---- Import and export -------------------------------------------------------------

export const STYLES_FILE_FORMAT = 'grammarfree-styles';
export const STYLES_FILE_VERSION = 1;

export interface StylesFile {
  format: typeof STYLES_FILE_FORMAT;
  version: number;
  styles: Omit<WritingStyle, 'id'>[];
}

/** The user's own styles as a file another browser can import. Ids stay behind; import gives new ones. */
export function exportStyles(styles: WritingStyle[]): string {
  const file: StylesFile = {
    format: STYLES_FILE_FORMAT,
    version: STYLES_FILE_VERSION,
    styles: styles.map(({ id: _id, ...rest }) => rest),
  };
  return JSON.stringify(file, null, 2);
}

/**
 * Read a styles file. Takes the exported shape, a bare array of styles, or one
 * style. All or nothing: one bad style rejects the file, naming which and why.
 * The result has fresh ids and names that don't clash with `existing`.
 */
export function importStyles(text: string, existing: WritingStyle[]): Checked<WritingStyle[]> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON. Export styles from grammarfree and try that file." };
  }
  let list: unknown[];
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object' && 'styles' in data) {
    const f = data as Record<string, unknown>;
    if (f.format !== undefined && f.format !== STYLES_FILE_FORMAT) return { ok: false, error: "That file isn't a grammarfree styles file." };
    if (typeof f.version === 'number' && f.version > STYLES_FILE_VERSION)
      return { ok: false, error: 'That file comes from a newer grammarfree. Update the extension, then import it again.' };
    if (!Array.isArray(f.styles)) return { ok: false, error: '“styles” in that file should be a list.' };
    list = f.styles;
  } else if (data && typeof data === 'object' && 'name' in data) list = [data];
  else return { ok: false, error: "That file doesn't contain any styles." };

  if (!list.length) return { ok: false, error: 'That file has no styles in it.' };
  if (existing.length + list.length > STYLE_LIMITS.count)
    return { ok: false, error: `You can keep up to ${STYLE_LIMITS.count} styles. Delete some, or import a shorter file.` };

  const names = [...BUILTIN_STYLES, ...existing].map((s) => s.name);
  const out: WritingStyle[] = [];
  for (const [i, item] of list.entries()) {
    const c = validateStyle(item, list.length > 1 ? `Style ${i + 1}` : 'The style');
    if (!c.ok) return c;
    const name = freeName(c.value.name, names);
    names.push(name);
    out.push({ ...c.value, id: newStyleId(), name });
  }
  return { ok: true, value: out };
}

// ---- Prompt ----------------------------------------------------------------------------

const TONE_ASK: Record<StyleTone, string> = {
  neutral: 'even and neutral',
  warm: 'warm and friendly',
  confident: 'confident and assured, without hedging',
  direct: 'direct and to the point',
  playful: 'light and playful',
  diplomatic: 'tactful and diplomatic',
};
const LENGTH_ASK: Record<StyleLength, string> = {
  concise: 'Keep it concise: cut filler and say it in fewer words.',
  balanced: 'Keep about the same length.',
  detailed: 'Be thorough: add helpful detail and smooth transitions.',
};

/**
 * The exact text a style adds to the system prompt of a rewrite or draft. The
 * options page shows it live as the user edits.
 */
export function styleFragment(style: WritingStyle): string {
  const lines = [
    `Writing style “${style.name}”. This takes precedence over the writing goals.`,
    `- Tone: ${TONE_ASK[style.tone]}. Formality: ${style.formality}.`,
    `- ${LENGTH_ASK[style.length]}`,
  ];
  if (style.audience) lines.push(`- Audience: ${style.audience}`);
  if (style.goal) lines.push(`- Goal: ${style.goal}`);
  if (style.instructions) lines.push(`- Also: ${style.instructions}`);
  if (style.example)
    lines.push(`Match the voice, rhythm and word choice of this example, not its content or facts:\n<example>\n${style.example}\n</example>`);
  return lines.join('\n');
}
