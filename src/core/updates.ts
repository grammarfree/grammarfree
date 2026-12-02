/*
  Quiet update check for manual GitHub Release installs.
  Chrome Web Store installs carry `update_url` in their manifest and auto-update
  through Chrome, so they never make this request. Manual installs check GitHub's
  latest release metadata at most once a day (sending no user text or identifier)
  and show a quiet banner in the popup and Settings when a newer stable version
  is out. No remote code is ever downloaded or executed.
*/

export const RELEASES_API = 'https://api.github.com/repos/grammarfree/grammarfree/releases/latest';
export const RELEASES_URL = 'https://github.com/grammarfree/grammarfree/releases/latest';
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

/** Parses a plain `vX.Y.Z` or `X.Y.Z` version. Pre-releases and malformed strings return null. */
export function parseVersion(raw: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(raw.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Positive if `a` is newer than `b`, negative if older, 0 if equal or unparseable. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! - pb[i]!;
  }
  return 0;
}

/** Store-installed extensions carry `update_url` and auto-update through Chrome. */
export function isStoreInstall(manifest?: { update_url?: string }): boolean {
  const m = manifest ?? (typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.() : undefined);
  return typeof m?.update_url === 'string' && m.update_url.length > 0;
}

export function currentVersion(): string {
  return (typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.()?.version : undefined) ?? '0.0.0';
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
 * Checks GitHub's latest stable release for manual installs.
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
    const res = await f(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctl.signal,
    });
    if (!res.ok) return { current, storeManaged: false, update: visibleFrom(prev, current, opts.force) };
    const body = (await res.json()) as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown };
    if (body.draft || body.prerelease || typeof body.tag_name !== 'string') {
      await kv.set({ [STORAGE_KEY]: { dismissed: prev?.dismissed, checkedAt: now } });
      return { current, storeManaged: false, update: null };
    }
    const parsed = parseVersion(body.tag_name);
    if (!parsed) {
      await kv.set({ [STORAGE_KEY]: { dismissed: prev?.dismissed, checkedAt: now } });
      return { current, storeManaged: false, update: null };
    }
    const version = parsed.join('.');
    const url = typeof body.html_url === 'string' && body.html_url.startsWith('https://github.com/grammarfree/')
      ? body.html_url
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
