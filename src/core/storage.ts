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

export const OPENAI_DEFAULT_MODEL = 'gpt-6-luna';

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
  rulesOff: [],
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

/** Only OpenAI's own service shut down this model. Other servers may still offer it. */
function migrateOpenAi(p: ProviderConfig): ProviderConfig {
  if (p.kind !== 'openai-compatible' || p.model !== 'gpt-5-mini') return p;
  if (p.baseUrl !== undefined) {
    try {
      if (new URL(p.baseUrl).host !== 'api.openai.com') return p;
    } catch {
      return p;
    }
  }
  return { ...p, model: OPENAI_DEFAULT_MODEL };
}

/** A setup as it is saved: with the model that replaced a retired default. */
export const migrateProvider = (p: ProviderConfig): ProviderConfig => migrateOpenAi(migrateGemini(p));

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
  const savedOpenAi = saved['openai-compatible'];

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
    ...(s.provider ? { provider: migrateProvider(s.provider) } : {}),
    savedProviders: {
      ...saved,
      ...(saved.gemini ? { gemini: migrateGemini(saved.gemini) } : {}),
      ...(savedOpenAi ? { 'openai-compatible': migrateOpenAi(savedOpenAi) } : {}),
    },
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
    rulesOff: strings(s.rulesOff),
    showBuddy: typeof s.showBuddy === 'boolean' ? s.showBuddy : true,
    pausedUntil: typeof s.pausedUntil === 'number' && s.pausedUntil > now ? s.pausedUntil : null,
    sitePauses,
    styles,
    activeStyle: known(s.activeStyle) ? s.activeStyle : null,
    siteStyles: Object.fromEntries(Object.entries(stringMap(s.siteStyles)).filter(([, id]) => known(id))),
  };
}

/**
 * The backups to store over ones this build doesn't know (a newer build's). Those stay: where they were while
 * the list is untouched, else after the ones this build knows. A known one hidden because it was the provider
 * in use goes, or it would be a backup again once the provider changes.
 */
function keepNewerBackups(raw: unknown, before: string[], after: string[]): { fallbackProviders?: unknown[] } {
  if (!Array.isArray(raw)) return {};
  const unknown = raw.filter((x) => !PROVIDER_KINDS.has(x));
  return { fallbackProviders: same(before, after) ? raw.filter((x) => unknown.includes(x) || after.includes(x)) : [...after, ...unknown] };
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

const LOCK = 'grammarfree:settings';
export const locked = <T>(work: () => Promise<T>): Promise<T> => (globalThis.navigator?.locks ? navigator.locks.request(LOCK, work) : work());

/**
 * Settings are read, changed and written whole, so writers take turns through a
 * lock shared by the extension's pages and its worker. A content script's lock
 * would belong to the web page, so content scripts send their changes to the
 * worker instead of calling this. `needs` is a storage key that must still be there for the change to count.
 */
export function updateSettings(patch: SettingsPatch, needs?: string): Promise<Settings> {
  const at = place();
  return locked(() => write(patch, at, needs));
}

/** What an open page is changing, one key per change, in the order they were made. It is null once saved. */
const LEFT = 'change:';
type Left = { before: Partial<Settings>; after: Partial<Settings>; erased?: string };

/** Whether a storage event says that a page left a change to save. */
export const leftChange = (changes: Record<string, { newValue?: unknown }>) => Object.keys(changes).some((k) => k.startsWith(LEFT) && changes[k]!.newValue);

/**
 * A page's first use of locks takes Chrome longer than a storage write, so a new page's change would
 * reach the worker before the page is in the queue. Pages call this before they show anything to change.
 */
export const warmLocks = (): Promise<unknown> => navigator.locks.query().catch(() => {});

/**
 * A change's place among all others, taken when it is asked for: a page can wait for its turn while a
 * newer change is made elsewhere. A page's next one sorts after its last even if the clock goes back.
 */
let last = 0;
const place = () => `${LEFT}${(last = Math.max(Date.now(), last + 1))}:${crypto.randomUUID()}`;

/**
 * Makes a page's change like updateSettings, but the change survives the page closing at once.
 * Saving takes a read and then a write, and a page that closes in between loses it. So what changed
 * on screen is also left in storage with one write, sent before this returns: that lands even if the
 * page closes, and wakes the worker (a message to a sleeping worker is dropped with its page). The
 * worker saves it if the page is gone by its turn. Once everything was erased, a change to settings
 * `shown` from before that is dropped, wherever it waits.
 */
export function changeSettings(shown: Settings, patch: SettingsPatch): Promise<Settings> {
  const after = typeof patch === 'function' ? patch(shown) : patch;
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, shown[k as keyof Settings]]));
  const key = place();
  // Both locks are asked for before the write, so the worker it wakes queues behind this page (see warmLocks).
  const saved = locked(async () => write(patch, key, await leaving, [], shown));
  // Held until the change is saved or the page is gone. It tells others whose change this is.
  void globalThis.navigator?.locks?.request(key, () => saved.catch(() => {}));
  // Storage too full for the copy may still have room for the change itself.
  const leaving = chrome.storage.local.set({ [key]: { before, after, erased: shown.erased } }).then(() => key, () => undefined);
  return saved;
}

const waitingIn = (all: Record<string, unknown>) => Object.keys(all).filter((k) => k.startsWith(LEFT) && all[k]).sort();

/**
 * Saves the changes of pages that closed before they could. Each change's own lock comes free once its
 * page has saved it or is gone, so whatever is still here after that is saved, however the queue looks.
 */
export async function saveLeftChanges(): Promise<void> {
  const left = waitingIn(await chrome.storage.local.get(null));
  await Promise.all(left.map((k) => globalThis.navigator?.locks?.request(k, () => {})));
  await locked(() => write(undefined, '', undefined, left));
}

/**
 * Only inside the lock. `at` is the patch's place, and where a page left its copy of it. `needs` is what
 * must still be stored for the patch to count. `orphans` are known to have no page to save them. `shown` is
 * what the patch's page showed.
 */
async function write(patch?: SettingsPatch, at = '', needs?: string, orphans: string[] = [], shown?: Settings): Promise<Settings> {
  const all = await chrome.storage.local.get(null);
  const raw: unknown = all.settings;
  const cur = migrateSettings(raw);
  // Changes from before an erase go too, even those left in storage after it.
  const ended = waitingIn(all).filter((k) => (all[k] as Left).erased !== cur.erased);
  if (ended.length) await chrome.storage.local.remove(ended).catch(() => {});
  for (const k of ended) delete all[k];
  if (shown && shown.erased !== cur.erased) return cur;
  // Already saved for this page, or erased.
  if (needs && !all[needs]) return cur;
  // Changes whose page is gone are saved here too, each in its place. An open page saves its own.
  // To save it, that page must be waiting for this lock. Its change's own lock is no sign of life: Chrome
  // frees a closed page's locks one by one, so that one can outlast the page's place in this queue.
  const { held = [], pending = [] } = (await globalThis.navigator?.locks?.query()) ?? {};
  const waiting = new Set(pending.filter((l) => l.name === LOCK).map((l) => l.clientId));
  const open = new Set(held.filter((l) => waiting.has(l.clientId) && !orphans.includes(l.name!)).map((l) => l.name));
  const gone = waitingIn(all).filter((k) => k !== at && !open.has(k));
  if (!patch && !gone.length) return cur;

  const mergeAll = (s: Settings, keys: string[]) => keys.reduce((now, k) => merge(now, all[k] as Left), s);
  const older = mergeAll(cur, gone.filter((k) => k < at));
  const next = mergeAll(applyPatch(older, patch ?? {}), gone.filter((k) => k > at));
  let settings: object = next;
  if (isRecord(raw) && typeof raw.version === 'number' && raw.version > SETTINGS_VERSION) {
    // Written by a newer build: store only what this change touched, over what that
    // build stored, so this build's cleanup of data it can't read isn't saved.
    const touched = Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(v, cur[k as keyof Settings])));
    if (touched.styles) touched.styles = keepNewerStyles(raw.styles, cur.styles, next.styles);
    settings = { ...raw, ...touched };
  }
  if (isRecord(raw)) settings = { ...settings, ...keepNewerBackups(raw.fallbackProviders, cur.fallbackProviders, next.fallbackProviders) };
  // One write saves the settings and ends the changes in them: both land, or neither does.
  const save = (done: string[]) => chrome.storage.local.set({ settings, ...Object.fromEntries(done.map((k) => [k, null])) });
  try {
    await save(needs === at ? [...gone, at] : gone);
  } catch (e) {
    if (needs !== at) throw e;
    // This page is still open, so it can do without its copy, and shows it if there is no room even so.
    await chrome.storage.local.remove(at);
    await save(gone);
  }
  const over = Object.keys(all).filter((k) => k.startsWith(LEFT) && (k === at || !open.has(k)));
  if (over.length) await chrome.storage.local.remove(over).catch(() => {});
  return next;
}

/**
 * A closed page's change, made to the settings stored by now. Lists and records are merged entry by
 * entry, so what others changed meanwhile stays. A provider goes in whole: merged, one's key could
 * end up with another's address.
 */
function merge(now: Settings, { before, after }: Left): Settings {
  const out: Record<string, unknown> = { ...now };
  for (const k of Object.keys(after) as (keyof Settings)[]) {
    const three: unknown[] = [before[k], after[k], now[k]];
    out[k] = k !== 'provider' && three.every((v) => v && typeof v === 'object') ? mergeEntries(...(three as [object, object, object])) : after[k];
  }
  return out as unknown as Settings;
}

function mergeEntries(before: object, after: object, now: object): object {
  const list = Array.isArray(after);
  // Styles go by their id; words, sites and backup providers by themselves.
  const entries = (v: object) => new Map<unknown, unknown>(Array.isArray(v) ? v.map((x) => [isRecord(x) ? x.id : x, x]) : Object.entries(v));
  const [was, mine, out] = [entries(before), entries(after), entries(now)];
  for (const id of was.keys()) if (!mine.has(id)) out.delete(id);
  // A style edited here but deleted elsewhere stays deleted.
  for (const [id, v] of mine) if (!same(v, was.get(id)) && !(list && was.has(id) && !out.has(id))) out.set(id, v);
  if (!list) return Object.fromEntries(out as Map<string, unknown>);
  // The stored order holds unless this change was a move.
  const moved = !same([...was.keys()].filter((id) => mine.has(id)), [...mine.keys()].filter((id) => was.has(id)));
  return [...new Set([...(moved ? mine.keys() : []), ...out.keys()])].filter((id) => out.has(id)).map((id) => out.get(id));
}

/**
 * Erases everything. Under each writer's lock, so none of them puts back what it had read before. A new
 * mark (Settings.erased) stays, so that what was read before is known to be from then, however late it comes.
 */
export async function eraseAll(): Promise<void> {
  // An open ChatGPT sign-in lives in the worker's memory, so the worker is told to stop it. Erasing doesn't wait
  // for the answer, which may never come: a sign-in that goes on finds another mark (signIn) or its tokens
  // (startChatGptSignIn) gone and saves nothing.
  void send({ type: 'chatgpt-cancel-sign-in' });
  // Both are sent at once, so the mark lands even if this page closes.
  const clear = (): Promise<unknown> => Promise.all([
    chrome.storage.local.clear(),
    chrome.storage.local.set({ settings: { version: SETTINGS_VERSION, erased: crypto.randomUUID() } }),
  ]);
  // Renewing a ChatGPT sign-in can take seconds, so erasing doesn't wait for its lock. What it gets is written under
  // the settings lock (writeState), by which time the sign-in is gone and nothing is stored.
  await ['grammarfree:stats', 'grammarfree:reports', 'grammarfree:dismissals', LOCK].reduce((work, name) => () => navigator.locks.request(name, work), clear)();
  // The worker keeps the site of each tab whose toolbar button it painted. The tabs stay known, so their buttons
  // still follow the settings, but not their sites.
  const painted = await chrome.storage.session.get(null);
  await chrome.storage.session.set(Object.fromEntries(Object.keys(painted).map((tab) => [tab, ''])));
}

/** Adds a word unless it is already there in any case. */
export const withWord = (dictionary: string[], word: string) =>
  dictionary.some((w) => w.toLowerCase() === word.toLowerCase()) ? dictionary : [...dictionary, word];

export const isProviderConfigured = (p: ProviderConfig | undefined) =>
  !!p && (p.kind === 'chatgpt' ? !!p.account : p.kind === 'chrome-ai' || p.kind === 'ollama' || p.kind === 'lmstudio' || !!p.apiKey);

export const sameProvider = (a: ProviderConfig, b: ProviderConfig) =>
  a.kind === b.kind && (a.baseUrl ?? '') === (b.baseUrl ?? '') && (a.apiKey ?? '') === (b.apiKey ?? '') && (a.model ?? '') === (b.model ?? '') && (a.account ?? '') === (b.account ?? '');

/** Why a request was refused: the setup it was for is no longer the stored one. */
export const SETUP_CHANGED = "Your AI setup was changed in another window. Check what's shown here, then try again.";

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
  const { goals, dialect, categories, strictness, checkDelay, writingHelpers, selectionToolbar, suppressNativeSpellcheck, cardDetail, localChecks, aiChecks, dictionary, rulesOff, buddy, showBuddy, pausedUntil, styles, activeStyle, enabled } = s;
  return {
    dialect, strictness, checkDelay, selectionToolbar, suppressNativeSpellcheck, cardDetail, localChecks, aiChecks, dictionary, rulesOff, showBuddy, pausedUntil, styles, activeStyle, enabled,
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

/** Chrome's words when the worker goes away with a message unanswered. Other times sendMessage just resolves undefined. */
const WORKER_GONE = /message (channel|port) closed|Receiving end does not exist/;

const noAnswer = () => ({ ok: false as const, code: 'no-answer', error: 'grammarfree stopped before it could answer. Try again.' });

/** Whether grammarfree was updated under this page, which then can't reach it: Chrome takes `chrome.runtime.id` away, and calls throw. */
export const cutOff = (): boolean => {
  try {
    return !chrome.runtime.id;
  } catch {
    return true;
  }
};

/** Typed wrapper for messaging the background worker. Never throws: after an update, Chrome throws from sendMessage itself. */
export async function send<R extends import('./types').Request>(req: R): Promise<import('./types').Response<R>> {
  try {
    return (await chrome.runtime.sendMessage(req)) ?? noAnswer();
  } catch (e) {
    const text = String(e);
    if (text.includes('context invalidated') || cutOff()) return { ok: false, code: 'updated', error: 'grammarfree was updated. Reload this page to keep checking.' };
    return WORKER_GONE.test(text) ? noAnswer() : { ok: false, error: text };
  }
}
