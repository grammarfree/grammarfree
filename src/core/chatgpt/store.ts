import { locked } from '../storage';
import type { Settings } from '../types';
import { DIRECT_SCOPE, isHostId, newHostId, type TokenSet } from './oauth';

/*
  What grammarfree keeps about a ChatGPT sign-in, in chrome.storage.local under
  one key. Settings never hold any of it, and no page or message ever receives
  a token: pages ask the worker for a ChatGptStatus instead.

  Sign-out drops the tokens and keeps the host id and the account's client id,
  so signing back in reuses the same registration.
*/

export const STORAGE_KEY = 'chatgpt';

export interface KV {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export const chromeKV = (): KV => chrome.storage.local;

export interface Account {
  /** The issued `oaiapp_` client id. */
  clientId: string;
  issuer?: string;
  subject?: string;
  email?: string;
}

export interface ChatGptState {
  hostId?: string;
  account?: Account;
  tokens?: TokenSet;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export const loadState = async (kv: KV = chromeKV()): Promise<ChatGptState> => readState((await kv.get(STORAGE_KEY))[STORAGE_KEY]);

/** A stored record, as far as it is well formed. */
export function readState(raw: unknown): ChatGptState {
  if (!isRecord(raw)) return {};
  const a = raw.account;
  const t = raw.tokens;
  return {
    hostId: isHostId(raw.hostId) ? raw.hostId : undefined,
    account: isRecord(a) && str(a.clientId) ? { clientId: a.clientId as string, issuer: str(a.issuer), subject: str(a.subject), email: str(a.email) } : undefined,
    tokens:
      isRecord(t) && str(t.accessToken) && typeof t.expiresAt === 'number'
        ? {
            accessToken: t.accessToken as string,
            idToken: str(t.idToken),
            refreshToken: str(t.refreshToken),
            tokenType: str(t.tokenType) ?? 'Bearer',
            expiresAt: t.expiresAt,
            scopes: Array.isArray(t.scopes) ? t.scopes.filter((s): s is string => typeof s === 'string') : [],
            savedAt: typeof t.savedAt === 'number' ? t.savedAt : 0,
          }
        : undefined,
  };
}

/** Writers take turns, in the worker and the pages alike (the same lock refreshes use). */
export const LOCK = 'grammarfree:chatgpt';
export const withLock = <T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> =>
  globalThis.navigator?.locks ? navigator.locks.request(LOCK, { signal }, work) : work();

/**
 * Changes the stored state from what is stored at write time. Call inside withLock if you read first.
 * It also takes the settings lock, as erasing does, so an erase can't come between the read and the write.
 */
export const writeState = (change: (s: ChatGptState) => ChatGptState | Promise<ChatGptState>, kv: KV = chromeKV()): Promise<ChatGptState> =>
  locked(async () => {
    const cur = await loadState(kv);
    const next = await change(cur);
    if (next !== cur) await kv.set({ [STORAGE_KEY]: next });
    return next;
  });

/**
 * Notes which erase was the last one (Settings.erased). The function it gives says whether there has been
 * another since; inside writeState's `change` that answer holds for the write.
 */
export async function eraseWatch(kv: KV = chromeKV()): Promise<() => Promise<boolean>> {
  const last = async () => ((await kv.get('settings')).settings as Partial<Settings> | undefined)?.erased;
  const before = await last();
  return async () => (await last()) !== before;
}

/** The host id, made and saved before the first sign-in so every later one reuses it. */
export const ensureHostId = (kv: KV = chromeKV(), make: () => string | Promise<string> = newHostId): Promise<string> =>
  withLock(async () => (await writeState(async (s) => (s.hostId ? s : { ...s, hostId: await make() }), kv)).hostId!);

/** What a page may know: who is signed in and whether the plan is usable. Never a token. */
export interface ChatGptStatus {
  signedIn: boolean;
  email?: string;
  /** The `chatgpt.tokens.use.direct` scope was granted, so requests can use the plan. */
  planEnabled: boolean;
}

export const statusOf = (s: ChatGptState): ChatGptStatus => ({
  signedIn: !!s.tokens,
  email: s.account?.email,
  planEnabled: !!s.tokens && s.tokens.scopes.includes(DIRECT_SCOPE),
});

/**
 * Drops every token and the signed-in identity. The host id and the issued client
 * id stay, so signing back in reuses the registration, and so a different ChatGPT
 * account can be used after signing out. With nothing to drop, as after an erase, the state stays as it is.
 */
export const withoutTokens = (s: ChatGptState): ChatGptState =>
  s.account || s.tokens ? { hostId: s.hostId, account: s.account && { clientId: s.account.clientId } } : s;

/**
 * Counts sign-outs in this worker. A sign-in that began before one must not
 * store tokens afterwards, or it would undo the sign-out.
 */
let epoch = 0;
const enders = new Set<() => void>();
export const currentEpoch = () => epoch;
/** Ends sign-out's world: later sign-in writes are refused, and sign-ins still waiting on the user stop now. */
export const endSessions = () => {
  epoch++;
  [...enders].forEach((end) => end());
};
/** Registers something to stop on sign-out; returns how to unregister it. */
export const onEndSessions = (end: () => void) => {
  enders.add(end);
  return () => void enders.delete(end);
};
