/*
  Quiet update check for manual GitHub Release installs.
  Chrome Web Store installs carry `update_url` in their manifest and auto-update
  through Chrome, so they never make this request. Manual installs check GitHub's
  release metadata at most once a day (sending no user text or identifier) and show
  a quiet banner in the popup and Settings when a newer version is out. A stable
  install (version_name x.y.z) only hears about stable releases. A beta install
  (version_name x.y.z-beta.N, set by .github/workflows/beta-release.yml) hears about
  newer betas and newer stable releases. No remote code is ever downloaded or executed.
*/

export const RELEASES_API = 'https://api.github.com/repos/grammarfree/grammarfree/releases/latest';
/** Recent releases, betas included. The rolling `beta` release has no version tag and is skipped. */
export const RELEASES_LIST_API = 'https://api.github.com/repos/grammarfree/grammarfree/releases?per_page=30';
export const RELEASES_URL = 'https://github.com/grammarfree/grammarfree/releases';
export const UPDATE_ALARM = 'check-updates';
export const UPDATE_CHECK_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8_000;
const STORAGE_KEY = 'updateCheck';

export interface UpdateInfo {
  version: string;
  url: string;
  checkedAt: number;
  dismissed?: boolean;
}

export interface StoredUpdate {
  latest?: string;
  url?: string;
  dismissed?: string;
  checkedAt: number;
}

export interface UpdateStatus {
  current: string;
  storeManaged: boolean;
  update: UpdateInfo | null;
}

export interface UpdateKV {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const chromeKV = (): UpdateKV => chrome.storage.local;

export type Version = [number, number, number] | [number, number, number, number];

/**
 * Parses `X.Y.Z` or `X.Y.Z-beta.N`, with or without a leading v. A beta has a fourth part, N.
 * Any other pre-release and malformed strings return null.
 */
export function parseVersion(raw: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-beta\.([1-9]\d*))?$/.exec(raw.trim());
  if (!m) return null;
  const core: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return m[4] ? [...core, Number(m[4])] : core;
}

export function formatVersion(v: Version): string {
  return v.length === 4 ? `${v[0]}.${v[1]}.${v[2]}-beta.${v[3]}` : v.join('.');
}

export function isBetaVersion(raw: string): boolean {
  return parseVersion(raw)?.length === 4;
}

/**
 * Positive if `a` is newer than `b`, negative if older, 0 if equal or unparseable.
 * A beta comes before the stable release of the same version: 0.2.0-beta.3 < 0.2.0.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 4; i++) {
    const x = pa[i] ?? Infinity;
    const y = pb[i] ?? Infinity;
    if (x !== y) return x === Infinity ? 1 : y === Infinity ? -1 : x - y;
  }
  return 0;
}

/** Store-installed extensions carry `update_url` and auto-update through Chrome. */
export function isStoreInstall(manifest?: { update_url?: string }): boolean {
  const m = manifest ?? (typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.() : undefined);
  return typeof m?.update_url === 'string' && m.update_url.length > 0;
}

/** The installed version, `X.Y.Z-beta.N` on a beta build (from version_name), else `X.Y.Z`. */
export function currentVersion(manifest?: { version?: string; version_name?: string }): string {
  const m = manifest ?? (typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.() : undefined);
  if (m?.version_name && parseVersion(m.version_name)) return m.version_name;
  return m?.version ?? '0.0.0';
}

interface ReleaseBody {
  tag_name?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
}

/** The newest release a build on `current` should hear about, or null when there is none. */
export function pickRelease(body: unknown, current: string): { version: string; html_url?: unknown } | null {
  const beta = isBetaVersion(current);
  const list = (Array.isArray(body) ? body : [body]) as ReleaseBody[];
  let best: { version: string; html_url?: unknown } | null = null;
  for (const r of list) {
    if (!r || typeof r !== 'object' || r.draft || typeof r.tag_name !== 'string') continue;
    const parsed = parseVersion(r.tag_name);
    if (!parsed) continue;
    // A stable build ignores betas, whether or not GitHub marks them as pre-releases.
    if (!beta && (r.prerelease || parsed.length === 4)) continue;
    const version = formatVersion(parsed);
    if (!best || compareVersions(version, best.version) > 0) best = { version, html_url: r.html_url };
  }
  return best;
}

export async function loadStoredUpdate(kv: UpdateKV = chromeKV()): Promise<StoredUpdate | null> {
  try {
    const raw = (await kv.get(STORAGE_KEY))[STORAGE_KEY];
    if (!raw || typeof raw !== 'object') return null;
    const s = raw as Record<string, unknown>;
    if (typeof s.checkedAt !== 'number') return null;
    return {
      latest: typeof s.latest === 'string' ? s.latest : undefined,
      url: typeof s.url === 'string' ? s.url : undefined,
      dismissed: typeof s.dismissed === 'string' ? s.dismissed : undefined,
      checkedAt: s.checkedAt,
    };
  } catch {
    return null;
  }
}

function visibleFrom(stored: StoredUpdate | null, current: string, includeDismissed = false): UpdateInfo | null {
  if (!stored?.latest) return null;
  // A notice cached by a beta build means nothing to a stable one installed over it.
  if (isBetaVersion(stored.latest) && !isBetaVersion(current)) return null;
  if (compareVersions(stored.latest, current) <= 0) return null;
  const dismissed = stored.dismissed === stored.latest;
  if (dismissed && !includeDismissed) return null;
  return {
    version: stored.latest,
    url: stored.url || RELEASES_URL,
    checkedAt: stored.checkedAt,
    ...(dismissed ? { dismissed: true } : {}),
  };
}

/** Returns the cached update banner status without hitting the network. */
export async function getUpdateStatus(opts: {
  kv?: UpdateKV;
  current?: string;
  storeManaged?: boolean;
} = {}): Promise<UpdateStatus> {
  const current = opts.current ?? currentVersion();
  const storeManaged = opts.storeManaged ?? isStoreInstall();
  if (storeManaged) return { current, storeManaged: true, update: null };
  const stored = await loadStoredUpdate(opts.kv);
  return { current, storeManaged: false, update: visibleFrom(stored, current) };
}

/** Dismisses the notification for `version` until a newer version ships. */
export async function dismissUpdate(version: string, kv: UpdateKV = chromeKV()): Promise<void> {
  const prev = await loadStoredUpdate(kv);
  await kv.set({
    [STORAGE_KEY]: {
      ...(prev ?? { checkedAt: Date.now() }),
      dismissed: version.replace(/^v/, ''),
    },
  });
}

/**
 * Checks GitHub's releases for manual installs: the latest stable one, or on a beta build the
 * newest beta or stable one.
 * Returns null when up-to-date, store-managed, or unreachable.
 */
export async function checkForUpdate(opts: {
  force?: boolean;
  fetch?: typeof fetch;
  kv?: UpdateKV;
  current?: string;
  storeManaged?: boolean;
  now?: number;
} = {}): Promise<UpdateStatus> {
  const current = opts.current ?? currentVersion();
  const storeManaged = opts.storeManaged ?? isStoreInstall();
  if (storeManaged) return { current, storeManaged: true, update: null };

  const kv = opts.kv ?? chromeKV();
  const now = opts.now ?? Date.now();
  const prev = await loadStoredUpdate(kv);
  if (!opts.force && prev && now - prev.checkedAt < UPDATE_CHECK_MS) {
    return { current, storeManaged: false, update: visibleFrom(prev, current) };
  }

  const f = opts.fetch ?? fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await f(isBetaVersion(current) ? RELEASES_LIST_API : RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctl.signal,
    });
    if (!res.ok) return { current, storeManaged: false, update: visibleFrom(prev, current, opts.force) };
    const picked = pickRelease(await res.json(), current);
    if (!picked) {
      await kv.set({ [STORAGE_KEY]: { dismissed: prev?.dismissed, checkedAt: now } });
      return { current, storeManaged: false, update: null };
    }
    const { version } = picked;
    const url = typeof picked.html_url === 'string' && picked.html_url.startsWith('https://github.com/grammarfree/')
      ? picked.html_url
      : RELEASES_URL;
    const newer = compareVersions(version, current) > 0;
    const next: StoredUpdate = newer
      ? { latest: version, url, dismissed: opts.force ? undefined : prev?.dismissed, checkedAt: now }
      : { dismissed: prev?.dismissed, checkedAt: now };
    await kv.set({ [STORAGE_KEY]: next });
    return { current, storeManaged: false, update: visibleFrom(next, current) };
  } catch {
    return { current, storeManaged: false, update: visibleFrom(prev, current) };
  } finally {
    clearTimeout(timer);
  }
}
