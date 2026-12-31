import { cleanStatsStore, ignoreLearnedWord, localDayKey, recordEvent, type StatsEvent } from './stats';
import { cleanStoredStyles } from './styles';
import type { FalsePositive, ProviderConfig, Settings, Stats, StatsStore, WritingStyle } from './types';

/**
 * Google's free Flash-Lite model. Google stopped serving gemini-2.5-flash-lite
 * to new users in 2026 ("no longer available to new users"), so the default
 * moved to 3.5 Flash-Lite, which the free tier covers.
 * https://ai.google.dev/gemini-api/docs/models
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/** Defaults this build once shipped, which stored settings may still hold. */
const RETIRED_GEMINI_DEFAULTS = ['gemini-2.5-flash-lite'];

/**
 * Version of the stored settings shape. Bump it with a step in `migrateSettings`
 * whenever stored data needs more than new defaults.
 *   1 (or none): everything up to 0.1, before writing styles.
 *   2: styles, a default style per site, pauses and showing the buddy.
 */
export const SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  provider: { kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: GEMINI_DEFAULT_MODEL },
  enabled: true,
  disabledSites: [],
  goals: { audience: 'general', formality: 'neutral', domain: 'general', intent: 'inform' },
  dialect: 'american',
  categories: { clarity: true, engagement: true, delivery: true },
  strictness: 'balanced',
  checkDelay: 'normal',
  writingHelpers: { factCheck: true, aiTells: true },
  selectionToolbar: true,
  suppressNativeSpellcheck: true,
  cardDetail: 'compact',
  localChecks: true,
  aiChecks: true,
  dictionary: [],
  savedProviders: {},
  fallbackProviders: [],
  buddy: { color: 'lemon', motion: 'lively' },
  showBuddy: true,
  pausedUntil: null,
  sitePauses: {},
  styles: [],
  activeStyle: null,
  siteStyles: {},
};

/**
 * Moves a Gemini setup off a model this build used to set by default. The
 * picker never offered these as a deliberate choice apart from the default, so
 * a stored copy almost always means the old default rather than a pick.
 */
const migrateGemini = <T extends ProviderConfig | undefined>(p: T): T =>
  p?.kind === 'gemini' && p.model && RETIRED_GEMINI_DEFAULTS.includes(p.model) ? { ...p, model: GEMINI_DEFAULT_MODEL } : p;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()))] : []);
const stringMap = (v: unknown): Record<string, string> =>
  isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
const PROVIDER_KINDS = new Set(['chatgpt', 'gemini', 'chrome-ai', 'ollama', 'lmstudio', 'openai-compatible', 'anthropic']);
const cleanFallbacks = (v: unknown, activeKind: string) =>
  Array.isArray(v)
    ? ([...new Set(v.filter((x): x is Settings['provider']['kind'] => typeof x === 'string' && PROVIDER_KINDS.has(x) && x !== activeKind))] as Settings['fallbackProviders'])
    : [];

/**
 * Bring stored settings, of any version, to the current shape. Pure, so tests
 * can feed it old data. Fields this build doesn't know (from a newer build) are
 * kept, so a downgrade and upgrade loses nothing.
 */
export function migrateSettings(raw: unknown, now = Date.now()): Settings {
  const s = (isRecord(raw) ? raw : {}) as Partial<Settings> & Record<string, unknown>;
  const from = typeof s.version === 'number' ? s.version : 1;
  const saved = isRecord(s.savedProviders) ? (s.savedProviders as Settings['savedProviders']) : DEFAULT_SETTINGS.savedProviders;

  const styles = cleanStoredStyles(s.styles);
  const ids = new Set(styles.map((x) => x.id));
  const known = (id: unknown): id is string => typeof id === 'string' && (id.startsWith('builtin:') || ids.has(id));
  // Expired pauses go; a site paused for good lives in disabledSites instead.
  const sitePauses = isRecord(s.sitePauses)
    ? Object.fromEntries(Object.entries(s.sitePauses).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > now))
    : {};

  return {
    ...DEFAULT_SETTINGS,
    ...s,
    // A newer build's settings keep their version, so this build doesn't claim them.
    version: Math.max(from, SETTINGS_VERSION),
    ...(s.provider ? { provider: migrateGemini(s.provider) } : {}),
    savedProviders: saved.gemini ? { ...saved, gemini: migrateGemini(saved.gemini) } : saved,
    fallbackProviders: cleanFallbacks(s.fallbackProviders, s.provider?.kind ?? DEFAULT_SETTINGS.provider.kind),
    goals: { ...DEFAULT_SETTINGS.goals, ...(isRecord(s.goals) ? s.goals : {}) },
    categories: { ...DEFAULT_SETTINGS.categories, ...(isRecord(s.categories) ? s.categories : {}) },
    strictness: s.strictness === 'light' || s.strictness === 'balanced' || s.strictness === 'thorough' ? s.strictness : DEFAULT_SETTINGS.strictness,
    checkDelay: s.checkDelay === 'fast' || s.checkDelay === 'normal' || s.checkDelay === 'relaxed' ? s.checkDelay : DEFAULT_SETTINGS.checkDelay,
    writingHelpers: { ...DEFAULT_SETTINGS.writingHelpers, ...(isRecord(s.writingHelpers) ? s.writingHelpers : {}) },
    selectionToolbar: typeof s.selectionToolbar === 'boolean' ? s.selectionToolbar : true,
    suppressNativeSpellcheck: typeof s.suppressNativeSpellcheck === 'boolean' ? s.suppressNativeSpellcheck : true,
    cardDetail: s.cardDetail === 'minimal' || s.cardDetail === 'compact' || s.cardDetail === 'detailed' ? s.cardDetail : DEFAULT_SETTINGS.cardDetail,
    buddy: { ...DEFAULT_SETTINGS.buddy, ...(isRecord(s.buddy) ? s.buddy : {}) },
    disabledSites: strings(s.disabledSites ?? DEFAULT_SETTINGS.disabledSites),
    dictionary: strings(s.dictionary ?? DEFAULT_SETTINGS.dictionary),
    showBuddy: typeof s.showBuddy === 'boolean' ? s.showBuddy : true,
    pausedUntil: typeof s.pausedUntil === 'number' && s.pausedUntil > now ? s.pausedUntil : null,
    sitePauses,
    styles,
    activeStyle: known(s.activeStyle) ? s.activeStyle : null,
    siteStyles: Object.fromEntries(Object.entries(stringMap(s.siteStyles)).filter(([, id]) => known(id))),
  };
}

/**
 * Styles to store over a newer build's: each style keeps the fields this build
 * doesn't know, and styles this build couldn't read stay, after the others.
 */
function keepNewerStyles(rawStyles: unknown, before: WritingStyle[], after: WritingStyle[]): unknown[] {
  const raw = Array.isArray(rawStyles) ? rawStyles.filter(isRecord) : [];
  const byId = new Map(raw.map((r) => [r.id, r]));
  const seen = new Set(before.map((s) => s.id));
  const unread = raw.filter((r) => !seen.has(r.id as string));
  return [...after.map((s) => ({ ...(byId.get(s.id) ?? {}), ...s })), ...unread];
}

export async function loadSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get('settings');
  return migrateSettings(settings);
}

/** Whether grammarfree should check on `host` now: on, not paused everywhere, not off or paused for the site. */
export function activeOn(s: Pick<Settings, 'enabled' | 'pausedUntil' | 'disabledSites' | 'sitePauses'>, host: string, now = Date.now()): boolean {
  if (!s.enabled) return false;
  if (s.pausedUntil && s.pausedUntil > now) return false;
  if (s.disabledSites.includes(host)) return false;
  const until = s.sitePauses[host];
  return !(until && until > now);
}

/** When a pause should end. 'hour' is an hour from now; 'tomorrow' is the next local midnight. */
export function pauseEnd(span: 'hour' | 'tomorrow', now = Date.now()): number {
  if (span === 'hour') return now + 60 * 60 * 1000;
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** When the soonest pause ends, if any is running, so a page can wake up at that moment. */
export function nextWake(s: Pick<Settings, 'pausedUntil' | 'sitePauses'>, host: string, now = Date.now()): number | null {
  const times = [s.pausedUntil, s.sitePauses[host]].filter((t): t is number => typeof t === 'number' && t > now);
  return times.length ? Math.min(...times) : null;
}

/**
 * A change to settings. Pass a function when the change depends on a current
 * value (adding to a list, flipping one goal): it runs against what is stored at
 * write time, so a change made meanwhile in another page or tab is kept.
 */
export type SettingsPatch = Partial<Settings> | ((s: Settings) => Partial<Settings>);

export const applyPatch = (s: Settings, patch: SettingsPatch): Settings => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const locked = async <T>(work: () => Promise<T>): Promise<T> =>
  globalThis.navigator?.locks ? navigator.locks.request('grammarfree:settings', work) : work();

/**
 * Settings are read, changed and written whole, so writers take turns through a
 * lock shared by the extension's pages and its worker. A content script's lock
 * would belong to the web page, so content scripts send their changes to the
 * worker instead of calling this.
 */
export const updateSettings = (patch: SettingsPatch): Promise<Settings> => locked(() => write(patch));

/** Only inside the lock. `done` names what to take out of storage in the same go. */
async function write(patch: SettingsPatch, done: string[] = []): Promise<Settings> {
  const { settings: raw } = await chrome.storage.local.get('settings');
  const cur = migrateSettings(raw);
  const next = applyPatch(cur, patch);
  let settings: object = next;
  if (isRecord(raw) && typeof raw.version === 'number' && raw.version > SETTINGS_VERSION) {
    // Written by a newer build: store only what this change touched, over what that
    // build stored, so this build's cleanup of data it can't read isn't saved.
    const touched = Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(v, cur[k as keyof Settings])));
    if (touched.styles) touched.styles = keepNewerStyles(raw.styles, cur.styles, next.styles);
    settings = { ...raw, ...touched };
  }
  await Promise.all([chrome.storage.local.set({ settings }), done.length ? chrome.storage.local.remove(done) : undefined]);
  return next;
}

/**
 * What a page changed (`before` to `after`), made to what is stored `now`. Records and lists are
 * merged entry by entry, so a change made meanwhile in another page or tab is kept.
 */
function merge(before: unknown, after: unknown, now: unknown): unknown {
  if (same(before, after)) return now;
  if (same(before, now)) return after;
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(now)) {
    // Styles go by their id; words, sites and backup providers by themselves.
    const byId = (list: unknown[]) => new Map(list.map((x) => [isRecord(x) ? x.id : x, x]));
    const [was, mine, theirs] = [byId(before), byId(after), byId(now)];
    // The stored order holds unless this change was a move.
    const moved = !same([...was.keys()].filter((id) => mine.has(id)), [...mine.keys()].filter((id) => was.has(id)));
    return [...new Set(moved ? [...mine.keys(), ...theirs.keys()] : [...theirs.keys(), ...mine.keys()])]
      // Added on either side, or removed on neither.
      .filter((id) => !was.has(id) || (mine.has(id) && theirs.has(id)))
      .map((id) => (!mine.has(id) ? theirs.get(id) : !theirs.has(id) ? mine.get(id) : merge(was.get(id), mine.get(id), theirs.get(id))));
  }
  // A provider goes in whole: merged, one's key could end up with another's address.
  if (isRecord(before) && isRecord(after) && isRecord(now) && !('kind' in after)) {
    const out = { ...now };
    for (const k of Object.keys({ ...before, ...after })) {
      out[k] = merge(before[k], after[k], now[k]);
      if (out[k] === undefined) delete out[k];
    }
    return out;
  }
  return after;
}

/** Changes that pages have made but not saved yet, one per key, in the order they were made. */
const LEFT = 'change:';
let made = 0;

/** Whether a storage event says that a page left a change to save. */
export const leftChange = (changes: Record<string, { newValue?: unknown }>) => Object.keys(changes).some((k) => k.startsWith(LEFT) && changes[k]!.newValue);

/**
 * Saves what a page changed. Saving takes a read and then a write, and a page that closes in between
 * loses it. So the change is first left in storage with one write, sent before this returns: that
 * lands even if the page closes at once, and wakes the worker to save it (a message to a sleeping
 * worker is dropped with its page). Whoever gets the lock first saves it, the page or the worker.
 */
export async function changeSettings(before: Settings, after: Settings): Promise<void> {
  const keys = (Object.keys(after) as (keyof Settings)[]).filter((k) => !same(before[k], after[k]));
  const only = (s: Settings) => Object.fromEntries(keys.map((k) => [k, s[k]]));
  if (keys.length) {
    const key = [Date.now(), String(made++).padStart(6, '0'), crypto.randomUUID()].join(':');
    await chrome.storage.local.set({ [LEFT + key]: { before: only(before), after: only(after) } });
  }
  await saveLeftChanges();
}

export const saveLeftChanges = (): Promise<void> => locked(async () => {
  const all = await chrome.storage.local.get(null);
  const left = Object.keys(all).filter((k) => k.startsWith(LEFT)).sort();
  if (!left.length) return;
  const changes = left.map((k) => all[k] as { before: unknown; after: unknown });
  await write((cur) => changes.reduce((s, c) => merge(c.before, c.after, s) as Settings, cur), left);
});

/** Adds a word unless it is already there in any case. */
export const withWord = (dictionary: string[], word: string) =>
  dictionary.some((w) => w.toLowerCase() === word.toLowerCase()) ? dictionary : [...dictionary, word];

export const isProviderConfigured = (p: ProviderConfig | undefined) =>
  !!p && (p.kind === 'chatgpt' ? !!p.account : p.kind === 'chrome-ai' || p.kind === 'ollama' || p.kind === 'lmstudio' || !!p.apiKey);

export const isConfigured = (s: Settings & { configured?: boolean }) =>
  s.configured ?? (isProviderConfigured(s.provider) || (s.fallbackProviders ?? []).some((k) => isProviderConfigured(s.savedProviders?.[k])));

// A worker-local signing key makes the public revision opaque, even for a
// guessable account name or endpoint. The worker never retains old API keys.
let revisionKey: Promise<CryptoKey> | undefined;
export async function providerRevision(p: ProviderConfig, includeModel = true): Promise<string> {
  revisionKey ??= crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const identity = [p.kind, p.baseUrl, p.account, p.accountRevision, p.apiKey, includeModel ? p.model : null];
  const bytes = new TextEncoder().encode(JSON.stringify(identity));
  const digest = await crypto.subtle.sign('HMAC', await revisionKey, bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}

export async function contentSettings(s: Settings, host: string) {
  const { goals, dialect, categories, strictness, checkDelay, writingHelpers, selectionToolbar, suppressNativeSpellcheck, cardDetail, localChecks, aiChecks, dictionary, buddy, showBuddy, pausedUntil, styles, activeStyle, enabled } = s;
  return {
    dialect, strictness, checkDelay, selectionToolbar, suppressNativeSpellcheck, cardDetail, localChecks, aiChecks, dictionary, showBuddy, pausedUntil, styles, activeStyle, enabled,
    goals: { audience: goals.audience, formality: goals.formality, domain: goals.domain, intent: goals.intent },
    categories: { clarity: categories.clarity, engagement: categories.engagement, delivery: categories.delivery },
    writingHelpers: { factCheck: writingHelpers.factCheck, aiTells: writingHelpers.aiTells },
    buddy: { color: buddy.color, motion: buddy.motion },
    provider: { kind: s.provider.kind }, configured: isProviderConfigured(s.provider) || (s.fallbackProviders ?? []).some((k) => isProviderConfigured(s.savedProviders?.[k])), providerRevision: await providerRevision(s.provider),
    disabledSites: s.disabledSites.includes(host) ? [host] : [],
    siteStyles: s.siteStyles[host] ? { [host]: s.siteStyles[host]! } : {},
    sitePauses: s.sitePauses[host] ? { [host]: s.sitePauses[host]! } : {},
  };
}

const today = () => localDayKey();

export async function loadStatsStore(): Promise<StatsStore> {
  const { statsStore, stats } = await chrome.storage.local.get(['statsStore', 'stats']);
  const cleaned = cleanStatsStore(statsStore);
  // Seed today from legacy `stats` if the new history store hasn't recorded today yet.
  const legacy = stats as Stats | undefined;
  if (legacy && legacy.day && !cleaned.history.some((d) => d.day === legacy.day) && legacy.checks + legacy.accepted > 0) {
    cleaned.history.push({
      day: legacy.day,
      checks: legacy.checks,
      accepted: legacy.accepted,
      dismissed: 0,
      byKind: {
        correctness: { accepted: legacy.accepted, dismissed: 0 },
        clarity: { accepted: 0, dismissed: 0 },
        engagement: { accepted: 0, dismissed: 0 },
        delivery: { accepted: 0, dismissed: 0 },
      },
    });
    cleaned.history.sort((a, b) => a.day.localeCompare(b.day));
  }
  return cleaned;
}

export async function loadStats(): Promise<Stats> {
  const { stats } = await chrome.storage.local.get('stats');
  const s = stats as Stats | undefined;
  return s && s.day === today() ? s : { day: today(), checks: 0, accepted: 0 };
}

export function recordStatsEvent(event: StatsEvent): Promise<void> {
  const write = async () => {
    const store = await loadStatsStore();
    const next = recordEvent(store, event);
    const cur = await loadStats();
    if (event.kind === 'check') cur.checks++;
    else if (event.kind === 'accepted') cur.accepted++;
    await chrome.storage.local.set({ stats: cur, statsStore: next });
  };
  return globalThis.navigator?.locks ? navigator.locks.request('grammarfree:stats', write) : write();
}

export function dismissLearnedWord(word: string): Promise<StatsStore> {
  const write = async () => {
    const store = await loadStatsStore();
    const next = ignoreLearnedWord(store, word);
    await chrome.storage.local.set({ statsStore: next });
    return next;
  };
  return globalThis.navigator?.locks ? navigator.locks.request('grammarfree:stats', write) : write();
}

export function clearStatsStore(): Promise<void> {
  const write = async () => {
    await chrome.storage.local.remove(['stats', 'statsStore']);
  };
  return globalThis.navigator?.locks ? navigator.locks.request('grammarfree:stats', write) : write();
}

export function bumpStats(field: 'checks' | 'accepted'): Promise<void> {
  return recordStatsEvent({ kind: field === 'checks' ? 'check' : 'accepted' });
}

// ---- False-positive reports ---------------------------------------------------------

/** Reports kept; older ones drop off. */
export const REPORTS_MAX = 200;

export async function loadReports(): Promise<FalsePositive[]> {
  const { reports } = await chrome.storage.local.get('reports');
  return Array.isArray(reports) ? (reports as FalsePositive[]) : [];
}

export function addReport(report: FalsePositive): Promise<void> {
  const write = async () => {
    const list = await loadReports();
    await chrome.storage.local.set({ reports: [...list, report].slice(-REPORTS_MAX) });
  };
  return globalThis.navigator?.locks ? navigator.locks.request('grammarfree:reports', write) : write();
}

export const clearReports = () => chrome.storage.local.set({ reports: [] });

/** Typed wrapper for messaging the background worker. Never throws: after an update, Chrome throws from sendMessage itself. */
export async function send<R extends import('./types').Request>(req: R): Promise<import('./types').Response<R>> {
  try {
    return await chrome.runtime.sendMessage(req);
  } catch (e) {
    return {
      ok: false,
      error: String(e).includes('context invalidated') ? 'grammarfree was updated. Reload this page to keep checking.' : String(e),
    };
  }
}
