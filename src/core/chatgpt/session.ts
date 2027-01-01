import { ChatGptError, hasPlanScope, refreshTokens, revokeRefreshToken, type TokenSet } from './oauth';
import { chromeKV, endSessions, loadState, statusOf, withLock, withoutTokens, writeState, type ChatGptState, type ChatGptStatus, type KV } from './store';

export interface SessionDeps {
  signal?: AbortSignal;
  kv?: KV;
  fetch?: typeof fetch;
  now?: () => number;
}

/** Keep the timer through body decoding, then release it even on failure. */
export async function within<T>(f: typeof fetch, ms: number, caller: AbortSignal | undefined, run: (timed: typeof fetch) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    caller?.throwIfAborted();
    return await run((input, init) => {
      const signals = [ctl.signal, caller, init?.signal].filter((s): s is AbortSignal => !!s);
      return f(input, { ...init, signal: AbortSignal.any(signals) });
    });
  } catch (error) {
    caller?.throwIfAborted();
    if (ctl.signal.aborted) throw new ChatGptError('failed', 'OpenAI did not respond in time.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Refresh this long before the access token expires. */
const SKEW_MS = 2 * 60 * 1000;
export const REFRESH_TIMEOUT_MS = 15_000;

/**
 * A usable access token. Refreshes happen one at a time under a lock shared
 * with sign-in and sign-out, because the refresh token rotates and a second
 * refresh with the old one would kill the session. A token that was refreshed
 * while this call waited for the lock is used as it is.
 */
export function getAccessToken(deps: SessionDeps = {}): Promise<string> {
  const kv = deps.kv ?? chromeKV();
  const f = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  return withLock(async () => {
    deps.signal?.throwIfAborted();
    const s = await loadState(kv);
    const t = s.tokens;
    if (!t || !s.account) throw new ChatGptError('not-signed-in', 'Sign in with ChatGPT in grammarfree settings.');
    if (!hasPlanScope(t.scopes)) {
      throw new ChatGptError('plan-not-enabled', 'ChatGPT is signed in, but plan usage was not allowed. Continue with ChatGPT again and approve it.');
    }
    if (t.expiresAt - SKEW_MS > now()) return t.accessToken;
    if (!t.refreshToken) {
      await writeState(withoutTokens, kv);
      throw new ChatGptError('not-signed-in', 'The ChatGPT sign-in expired. Sign in again.');
    }
    const request = { clientId: s.account.clientId, refreshToken: t.refreshToken };
    // Erasing doesn't wait for this lock, so the sign-in may be gone by the time OpenAI answers. Then nothing is written.
    const write = (change: (cur: ChatGptState) => ChatGptState) => writeState((cur) => {
      if (cur.tokens?.refreshToken !== t.refreshToken) throw new ChatGptError('not-signed-in', 'Sign in with ChatGPT in grammarfree settings.');
      return change(cur);
    }, kv);
    let next: TokenSet;
    try {
      next = await within(f, REFRESH_TIMEOUT_MS, deps.signal, timed => refreshTokens(timed, request, t, now()));
    } catch (e) {
      // Only a refresh OpenAI says is dead clears the tokens. A network or server failure keeps them.
      if (e instanceof ChatGptError && e.code === 'invalid-grant') {
        await write(withoutTokens);
        throw new ChatGptError('not-signed-in', 'The ChatGPT sign-in was ended or expired. Sign in again.');
      }
      throw e;
    }
    try {
      await write((cur) => ({ ...cur, tokens: next }));
    } catch (e) {
      // Erased meanwhile: the erase could only revoke the token this one replaced.
      if (e instanceof ChatGptError) void revoke({ account: s.account, tokens: next }, { fetch: f });
      throw e;
    }
    return next.accessToken;
  }, deps.signal);
}

/** Who is signed in, without any token. */
export async function currentStatus(kv: KV = chromeKV()): Promise<ChatGptStatus> {
  return statusOf(await loadState(kv));
}

/** How long each revocation request may take before sign-out goes on without it. */
export const REVOKE_TIMEOUT_MS = 8000;

/** Asks OpenAI to revoke a sign-in's refresh token: twice at most, each bounded. Says whether none is left there. */
export async function revoke({ account, tokens }: ChatGptState, deps: SessionDeps = {}): Promise<boolean> {
  const refreshToken = tokens?.refreshToken;
  let revoked = !refreshToken;
  if (refreshToken && account) {
    const request = { clientId: account.clientId, refreshToken };
    for (let attempt = 0; attempt < 2 && !revoked; attempt++) {
      revoked = await within(deps.fetch ?? fetch, REVOKE_TIMEOUT_MS, deps.signal, timed => revokeRefreshToken(timed, request));
    }
  }
  return revoked;
}

/**
 * Drops every token here first, so sign-out never waits on the network, then
 * asks OpenAI to revoke the refresh token (twice at most, each bounded).
 * `revoked` says whether OpenAI confirmed, so the page can tell the user to
 * disconnect the app in ChatGPT settings when it is false. `local` is what else signing out
 * changes here: it starts once the tokens are gone, without waiting for OpenAI.
 */
export async function signOut(deps: SessionDeps = {}, local: () => Promise<unknown> = async () => {}): Promise<{ revoked: boolean; status: ChatGptStatus }> {
  const kv = deps.kv ?? chromeKV();
  endSessions();
  const { before, status } = await withLock(async () => {
    const before = await loadState(kv);
    return { before, status: statusOf(await writeState(withoutTokens, kv)) };
  });
  const [revoked] = await Promise.all([revoke(before, deps), local()]);
  return { revoked, status };
}
