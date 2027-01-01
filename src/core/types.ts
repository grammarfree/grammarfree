/** Grammarly's four groupings, which users already understand. */
export type Category = 'correctness' | 'clarity' | 'engagement' | 'delivery';
export const CATEGORIES: Category[] = ['correctness', 'clarity', 'engagement', 'delivery'];

export interface Suggestion {
  /** Stable for the same span, text and replacement; used for dismissals and keys. */
  id: string;
  start: number;
  end: number;
  original: string;
  /** Best first. [''] deletes the span; [] means no automatic fix (explanation only). */
  replacements: string[];
  /** Short imperative, e.g. "Change the verb form". */
  title: string;
  explanation: string;
  category: Category;
  source: 'local' | 'ai';
  /** The Harper rule that raised it ("SpellCheck"), which the user can turn off. Local suggestions only. */
  rule?: string;
  /** Dismissed here before, so it is not shown. */
  remembered?: boolean;
  /** Harper's own lint kind ("Spelling", "Grammar", "Repetition"...), for local suggestions only. */
  lint?: string;
  /** Local spelling flags only: how many times this unknown word appears in the checked text. */
  repeats?: number;
  /** Set for the AI writing helpers: a claim worth checking, or a stock phrase that reads machine-made. */
  kind?: WritingKind;
  /** Local spelling flags only: a capitalised or CamelCase word seen more than once, so likely a name or term worth teaching. */
  name?: boolean;
}

export type WritingKind = 'fact' | 'ai-tell';

/** What the assistant's Review list can be narrowed to: everything, a category, or one of the writing helpers. */
export type ReviewFilter = 'all' | Category | WritingKind;
export type ProviderKind = 'chatgpt' | 'gemini' | 'chrome-ai' | 'ollama' | 'lmstudio' | 'openai-compatible' | 'anthropic';

export interface ProviderConfig {
  kind: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  /** ChatGPT sign-in only: who is signed in (the email, or a generic label). Not a secret; the tokens live apart from settings. */
  account?: string;
  /** A fresh identity for every successful ChatGPT sign-in, even without an email. */
  accountRevision?: string;
}

export interface CompleteOptions {
  signal?: AbortSignal;
  /** JSON Schema for the reply; providers that support structured output enforce it. */
  schema?: object;
}

export interface Provider {
  complete(system: string, user: string, opts?: CompleteOptions): Promise<string>;
}

export type Dialect = 'american' | 'british' | 'canadian' | 'australian' | 'indian';

export interface Goals {
  audience: 'general' | 'knowledgeable' | 'expert';
  formality: 'informal' | 'neutral' | 'formal';
  domain: 'general' | 'academic' | 'business' | 'technical' | 'casual' | 'creative' | 'email';
  intent: 'inform' | 'describe' | 'convince' | 'tell-a-story';
}

/** The paper colours the buddy comes in (src/ui/buddy/palette.ts). */
export type BuddyColor = 'lemon' | 'tangerine' | 'coral' | 'bubblegum' | 'lilac' | 'sky' | 'mint';

export interface BuddyPrefs {
  color: BuddyColor;
  /** Lively idles and performs; calm only reacts to what happens; still never moves. */
  motion: 'lively' | 'calm' | 'still';
}

/** How a writing style sounds. */
export type StyleTone = 'neutral' | 'warm' | 'confident' | 'direct' | 'playful' | 'diplomatic';
/** How much a rewrite in a style should trim or add. */
export type StyleLength = 'concise' | 'balanced' | 'detailed';

/**
 * A saved way of writing that rewrites and drafts follow (src/core/styles.ts).
 * Built-in styles live in code with ids starting `builtin:`; settings keep only
 * the user's own, in the order the user put them.
 */
export interface WritingStyle {
  id: string;
  name: string;
  description: string;
  tone: StyleTone;
  formality: Goals['formality'];
  length: StyleLength;
  /** Who reads it, in the user's words. */
  audience: string;
  /** What the writing is for, in the user's words. */
  goal: string;
  /** A sample to imitate ("write like this"). */
  example: string;
  /** Anything else, in the user's words. */
  instructions: string;
}

/** One suggestion the user reported as wrong. Kept in this browser only, under `reports`. */
export interface FalsePositive {
  at: number;
  host: string;
  category: Category;
  source: Suggestion['source'];
  title: string;
  original: string;
  replacement: string;
  /** The sentence around it, so the report makes sense later. */
  context: string;
}

export type Strictness = 'light' | 'balanced' | 'thorough';
export type CheckDelay = 'fast' | 'normal' | 'relaxed';
export type CardDetail = 'minimal' | 'compact' | 'detailed';

export interface WritingHelpers {
  factCheck: boolean;
  aiTells: boolean;
}

export interface Settings {
  /** Schema version of the stored settings (SETTINGS_VERSION in storage.ts). */
  version: number;
  /**
   * Which erase was the last one, if there was any: a random value left by eraseAll that says nothing else.
   * Whoever read the settings before an erase has another one than is stored, so what they still have to save is dropped.
   */
  erased?: string;
  provider: ProviderConfig;
  enabled: boolean;
  disabledSites: string[];
  goals: Goals;
  dialect: Dialect;
  /** Categories the AI should look for. Correctness is always on. */
  categories: Record<Exclude<Category, 'correctness'>, boolean>;
  /** How selective AI suggestions are: light (mistakes & clear wins), balanced, or thorough. */
  strictness: Strictness;
  /** How long to wait after typing pauses before running an AI check. */
  checkDelay: CheckDelay;
  /** Extra writing helpers: fact check and machine-made phrasing ("sounds generic"). */
  writingHelpers: WritingHelpers;
  /** Show the floating rewrite & synonym bar when selecting text in a field. */
  selectionToolbar: boolean;
  /** Hide the browser's built-in red spellcheck line while grammarfree is checking a field. */
  suppressNativeSpellcheck: boolean;
  /** How much information the inline suggestion card shows before expanding. */
  cardDetail: CardDetail;
  /** On-device Harper checks: instant, free, offline. */
  localChecks: boolean;
  /** AI checks through the configured provider. */
  aiChecks: boolean;
  dictionary: string[];
  /** Harper rules the user turned off, by rule id. */
  rulesOff: string[];
  /** Each provider's last setup, so switching away and back keeps its key and model. */
  savedProviders: Partial<Record<ProviderKind, ProviderConfig>>;
  /** Backup providers sent the same text, in order, when a request to the active provider fails. */
  fallbackProviders: ProviderKind[];
  buddy: BuddyPrefs;
  /** Whether the buddy sits in the corner of fields. Hidden, the shortcut and popup still open the assistant. */
  showBuddy: boolean;
  /** Paused everywhere until this time (ms since epoch); null when not paused. */
  pausedUntil: number | null;
  /** Hosts paused until a time (ms since epoch). `disabledSites` holds the ones switched off for good. */
  sitePauses: Record<string, number>;
  /** The user's own writing styles, in their order. */
  styles: WritingStyle[];
  /** The style rewrites use unless a site has its own; null for none. */
  activeStyle: string | null;
  /** A default style per host. */
  siteStyles: Record<string, string>;
}

/** What the page's quick settings may change. Categories carry only the ones that changed. */
export type QuickSet = Partial<Pick<Settings, 'goals' | 'dialect' | 'showBuddy' | 'activeStyle'>> & {
  categories?: Partial<Settings['categories']>;
};

export interface Stats {
  day: string; // YYYY-MM-DD
  checks: number;
  accepted: number;
}

export interface DayStats {
  day: string; // YYYY-MM-DD
  checks: number;
  accepted: number;
  dismissed: number;
  byKind: Record<Category, { accepted: number; dismissed: number }>;
}

export interface LearningData {
  dismissedWords: Record<string, number>;
  ignoredWords: string[];
}

export interface StatsStore {
  history: DayStats[];
  learning: LearningData;
}

export type RewriteMode =
  | 'improve' | 'shorten' | 'expand' | 'simplify' | 'formal' | 'friendly' | 'confident' | 'fix' | 'custom' | 'restyle';

export interface Tone {
  label: string;
  emoji: string;
  /** 0..1 */
  strength: number;
}

/** Messages from pages and extension pages to the background worker. */
export type Request =
  | { type: 'get-content-settings' }
  | { type: 'lint'; text: string; fieldId?: number; revision?: number }
  | { type: 'check'; text: string; goals?: Goals; fieldId?: number }
  // The field was closed or its page left: stop the check it sent.
  | { type: 'cancel-check'; fieldId: number }
  | { type: 'rewrite'; text: string; mode: RewriteMode; instruction?: string; context?: string; goals?: Goals; styleId?: string | null }
  | { type: 'synonyms'; word: string; sentence: string }
  | { type: 'tone'; text: string }
  | { type: 'compose'; prompt: string; goals?: Goals; styleId?: string | null }
  // Tests the stored provider, and only if it is the one named here: the one the page showed.
  | { type: 'test'; provider: ProviderConfig }
  // Sign in with ChatGPT. Only extension pages may send these (see handle in the worker); none carries or returns a token.
  | { type: 'chatgpt-status' }
  | { type: 'chatgpt-sign-in' }
  | { type: 'chatgpt-sign-out' }
  | { type: 'chatgpt-cancel-sign-in' }
  | { type: 'models'; provider: ProviderConfig }
  | { type: 'accepted'; category?: Category }
  | { type: 'dismissed'; category?: Category; word?: string }
  | { type: 'open-settings'; section?: string }
  // Settings changes from content scripts, which write through the worker (see updateSettings).
  | { type: 'add-word'; word: string }
  | { type: 'rule-off'; rule: string }
  | { type: 'rule-on'; rule: string }
  // Dismissals kept across reloads. The worker takes the site from the sender.
  | { type: 'remember'; marks: import('./dismissals').Mark[] }
  | { type: 'forget'; marks: import('./dismissals').Mark[] }
  | { type: 'recall'; marks: import('./dismissals').Mark[] }
  // What each Harper rule does, for settings (extension pages only).
  | { type: 'describe-rules'; rules: string[] }
  | { type: 'turn-on-ai' }
  | { type: 'site-style'; host: string; styleId: string | null }
  // Quick settings from the assistant on a page.
  | { type: 'quick-set'; patch: QuickSet }
  | { type: 'pause-site'; host: string; until: number | 'forever' }
  | { type: 'report'; report: Omit<FalsePositive, 'at'> }
  // Quiet update checks for manual GitHub Release installs (extension pages only).
  | { type: 'update-status' }
  | { type: 'check-update' }
  | { type: 'dismiss-update'; version: string }
  // Show a tab's state on the toolbar button (asleep where switched off). A page sends it
  // for its own tab; the popup names the tab it opened on.
  | { type: 'paint-button'; tabId?: number; url?: string }
  // Does nothing: receiving it keeps the worker running (see content/worker.ts).
  | { type: 'stay-awake' };

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string; status?: number; retryAfterSec?: number };

export interface ResponseMap {
  /** `cardShortcut`: the keys Chrome has for check-page, as it writes them; '' when it gave none. */
  'get-content-settings': Awaited<ReturnType<typeof import('./storage').contentSettings>> & { cardShortcut: string };
  lint: Suggestion[];
  check: Suggestion[];
  'cancel-check': null;
  rewrite: string;
  synonyms: string[];
  tone: Tone[];
  compose: string;
  test: Suggestion[];
  'chatgpt-status': import('./chatgpt/store').ChatGptStatus;
  'chatgpt-sign-in': import('./chatgpt/store').ChatGptStatus;
  'chatgpt-sign-out': { revoked: boolean };
  'chatgpt-cancel-sign-in': null;
  models: string[];
  accepted: null;
  dismissed: null;
  'open-settings': null;
  'add-word': null;
  'rule-off': null;
  'rule-on': null;
  remember: null;
  forget: null;
  recall: boolean[];
  'describe-rules': Record<string, string>;
  'turn-on-ai': null;
  'site-style': null;
  'quick-set': null;
  'pause-site': null;
  report: null;
  'update-status': import('./updates').UpdateStatus;
  'check-update': import('./updates').UpdateStatus;
  'dismiss-update': null;
  'paint-button': null;
  'stay-awake': null;
}

export type Response<R extends Request> = Result<ResponseMap[R['type']]>;
