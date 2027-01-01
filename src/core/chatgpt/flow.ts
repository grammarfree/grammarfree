import {
  CALLBACK_PORTS, ChatGptError, buildAuthorizeUrl, exchangeCode, isCallback, jwksLoader, newAttempt, newHostId, parseCallback,
  redirectUriFor, verifyIdToken, type Jwks,
} from './oauth';
import { revoke, within, type SessionDeps } from './session';
import { chromeKV, currentEpoch, ensureHostId, eraseWatch, onEndSessions, loadState, statusOf, withLock, writeState, type ChatGptState, type ChatGptStatus } from './store';

/*
  The interactive half of sign-in, run in the background worker.

  The authorize URL opens in a normal browser tab. OpenAI redirects it to
  http://127.0.0.1:<port>/auth/callback?code=...&state=..., where nothing is
  listening (an extension cannot bind a port, and does not need to). Chrome
  still reports the navigation to tabs.onUpdated, as a failed load of that
  address, so the worker reads the URL there and closes the tab at once.

  That is safe because of PKCE: the code in the URL is useless without the
  code_verifier, which exists only in this function's memory. State is checked
  before the code is used. Nothing is sent to any server but OpenAI's.
*/

/** Just what the flow needs from chrome.tabs, so tests can stand in for Chrome. */
export interface TabsApi {
  create(props: { url: string; active: boolean }): Promise<{ id?: number }>;
  remove(id: number): Promise<void>;
  onUpdated: Listeners<(tabId: number, change: { url?: string }, tab?: { url?: string; pendingUrl?: string }) => void>;
  onRemoved: Listeners<(tabId: number) => void>;
}
interface Listeners<F> {
  addListener(fn: F): void;
  removeListener(fn: F): void;
}

export interface FlowDeps extends SessionDeps {
  tabs?: TabsApi;
  /** Whether something already answers on this loopback port. */
  inUse?: (port: number) => Promise<boolean>;
  crypto?: Crypto;
  jwks?: Jwks | ((refresh?: boolean) => Promise<Jwks>);
  /** How long to wait for the user. */
  timeoutMs?: number;
  /** Called while waiting, to keep the worker awake. */
  tick?: () => void;
}

export const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
/** How long OpenAI may take to turn the code into tokens. */
export const EXCHANGE_TIMEOUT_MS = 15_000;

/**
 * A listener on 127.0.0.1 would mean the redirect lands on someone else's
 * server. If anything answers on the port, a request there is not ours.
 * "Connection refused" (fetch throws at once) is what we want to see.
 */
export async function portInUse(port: number, f: typeof fetch = fetch): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 1500);
  try {
    await f(`http://127.0.0.1:${port}/`, { mode: 'no-cors', signal: ctl.signal, cache: 'no-store', credentials: 'omit' });
    return true;
  } catch (e) {
    // A timeout means something holds the port but does not answer: busy too.
    return e instanceof DOMException && e.name === 'AbortError';
  } finally {
    clearTimeout(timer);
  }
}

export async function pickPort(inUse: (port: number) => Promise<boolean>): Promise<number> {
  for (const port of CALLBACK_PORTS) if (!(await inUse(port))) return port;
  throw new ChatGptError(
    'port-busy',
    `Something on this computer is already using ports ${CALLBACK_PORTS[0]}–${CALLBACK_PORTS.at(-1)}, which sign-in needs. Close it (another Codex or ChatGPT sign-in, for example) and try again.`,
  );
}

const cancelled = () => new ChatGptError('cancelled', 'Sign-in was cancelled because you signed out or erased your data.');

function waitForCallback(tabs: TabsApi, open: () => Promise<number | undefined>, redirectUri: string, timeoutMs: number, tick?: () => void): Promise<string> {
  return new Promise((resolve, reject) => {
    let tabId: number | undefined;
    let done = false;
    const ping = tick ? setInterval(tick, 20_000) : undefined;
    const finish = (then: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(ping);
      tabs.onUpdated.removeListener(onUpdated);
      tabs.onRemoved.removeListener(onRemoved);
      stopOnSignOut();
      then();
    };
    const close = () => {
      if (tabId !== undefined) void tabs.remove(tabId).catch(() => {});
    };
    const onUpdated = (id: number, change: { url?: string }, tab?: { url?: string; pendingUrl?: string }) => {
      if (id !== tabId) return;
      const url = [change.url, tab?.pendingUrl, tab?.url].find((u) => isCallback(u, redirectUri));
      if (url) finish(() => {
        close();
        resolve(url);
      });
    };
    const onRemoved = (id: number) => {
      if (id === tabId) finish(() => reject(new ChatGptError('cancelled', 'Sign-in was cancelled: the ChatGPT tab was closed.')));
    };
    const timer = setTimeout(() => finish(() => {
      close();
      reject(new ChatGptError('timeout', 'Sign-in took too long and was stopped. Try again.'));
    }), timeoutMs);
    tabs.onUpdated.addListener(onUpdated);
    tabs.onRemoved.addListener(onRemoved);
    const stopOnSignOut = onEndSessions(() => finish(() => {
      close();
      reject(cancelled());
    }));
    open().then(
      (id) => {
        tabId = id;
        // Stopped while the tab was opening: nobody is waiting for it any more.
        if (done) return close();
        if (id === undefined) finish(() => reject(new ChatGptError('failed', "Chrome didn't open the ChatGPT sign-in tab.")));
      },
      (e) => finish(() => reject(e)),
    );
  });
}

let jwksCache: ((refresh?: boolean) => Promise<Jwks>) | undefined;

/** Runs one sign-in and stores the result. Resolves with who is signed in; never with a token. */
export async function signIn(deps: FlowDeps = {}): Promise<ChatGptStatus> {
  const kv = deps.kv ?? chromeKV();
  const f = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const tabs = deps.tabs ?? (chrome.tabs as unknown as TabsApi);
  const crypto = deps.crypto ?? globalThis.crypto;

  // A sign-out or an erase from here on wins: storing anything then would sign the user back in. An erase is
  // noticed in storage too, as the message that stops this sign-in may never arrive.
  const epoch = currentEpoch();
  const erased = await eraseWatch(kv);
  const stopIfEnded = async () => {
    if (currentEpoch() !== epoch || (await erased())) throw cancelled();
  };
  const hostId = await ensureHostId(kv, async () => {
    await stopIfEnded();
    return newHostId();
  });
  const store = (change: (s: ChatGptState) => ChatGptState) =>
    withLock(() => writeState(async (s) => {
      await stopIfEnded();
      return change(s);
    }, kv));
  const before = await loadState(kv);
  const port = await pickPort(deps.inUse ?? ((p) => portInUse(p, f)));
  const redirectUri = redirectUriFor(port);
  // Fresh per attempt, held in this closure only.
  const attempt = await newAttempt(crypto);

  const url = buildAuthorizeUrl({
    clientId: before.account?.clientId,
    hostId,
    redirectUri,
    attempt,
    idTokenHint: before.tokens?.idToken,
    loginHint: before.account?.email,
  });
  // Signed out or erased while the port was picked: open no tab.
  await stopIfEnded();
  const callbackUrl = await waitForCallback(
    tabs,
    async () => (await tabs.create({ url, active: true })).id,
    redirectUri,
    deps.timeoutMs ?? SIGN_IN_TIMEOUT_MS,
    deps.tick,
  );
  await stopIfEnded();
  const callback = parseCallback(callbackUrl, attempt, before.account?.clientId);
  const clientId = before.account?.clientId ?? callback.clientId!;

  // Saved before the exchange, so a retry after an expired code reuses it instead of registering again.
  if (!before.account) await store((s) => ({ ...s, account: { clientId } }));

  // Not stopped by a sign-out: tokens OpenAI has already made could then not be revoked.
  const tokens = await within(f, EXCHANGE_TIMEOUT_MS, undefined, (timed) =>
    exchangeCode(timed, { clientId, code: callback.code, verifier: attempt.verifier, redirectUri }, now()));
  try {
    if (!tokens.idToken) throw new ChatGptError('invalid-id-token', 'OpenAI answered without an ID token, so the sign-in could not be verified.');
    const jwks = deps.jwks ?? (jwksCache ??= jwksLoader(f));
    const claims = await verifyIdToken(tokens.idToken, { clientId, nonce: attempt.nonce, now: now(), jwks });
    if (before.account?.subject && before.account.subject !== claims.sub) {
      throw new ChatGptError('account-mismatch', 'That ChatGPT account is not the one grammarfree was connected to. Sign out first to switch accounts.');
    }
    // The scope the token response actually granted decides whether the plan is usable (planEnabled).
    return statusOf(await store((s) => ({ ...s, account: { clientId, issuer: claims.iss, subject: claims.sub, email: claims.email }, tokens })));
  } catch (e) {
    // Refused, or cancelled while the tokens were on their way: nobody else knows of them, so they are ended here.
    void revoke({ account: { clientId }, tokens }, { fetch: f });
    throw e;
  }
}
