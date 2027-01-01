import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIRECT_SCOPE, JWKS_URL, jwksLoader, redirectUriFor, REVOKE_URL, TOKEN_URL, type TokenSet } from '../src/core/chatgpt/oauth';
import { pickPort, signIn, type TabsApi } from '../src/core/chatgpt/flow';
import { complete, listChatGptModels, pickModel, readResponse, responseError } from '../src/core/chatgpt/inference';
import { getAccessToken, signOut } from '../src/core/chatgpt/session';
import { signedOutPatch, useChatGpt } from '../src/core/chatgpt/settings';
import { loadState, STORAGE_KEY, writeState } from '../src/core/chatgpt/store';
import { createProvider, PROVIDERS } from '../src/core/providers';
import { DEFAULT_SETTINGS, isConfigured } from '../src/core/storage';
import { connState } from '../src/pages/connection';
import { json, memoryKV, signer, sse } from './helpers/chatgpt';

const HOST = 'urn:uuid:11111111-1111-4111-8111-111111111111';
const NOW = 1_700_000_000_000;
afterEach(() => vi.unstubAllGlobals());

const tokens = (over: Partial<TokenSet> = {}): TokenSet => ({
  accessToken: 'access-1', refreshToken: 'refresh-1', tokenType: 'Bearer', expiresAt: NOW + 3_600_000, scopes: ['openid', DIRECT_SCOPE], savedAt: NOW, ...over,
});
const signedIn = (over: Partial<TokenSet> = {}) =>
  memoryKV({ [STORAGE_KEY]: { hostId: HOST, account: { clientId: 'oaiapp_a', email: 'me@example.com', subject: 'user-1' }, tokens: tokens(over) } });

describe('getAccessToken', () => {
  it('returns the stored token while it is fresh, without calling OpenAI', async () => {
    const f = vi.fn();
    expect(await getAccessToken({ kv: signedIn(), fetch: f, now: () => NOW })).toBe('access-1');
    expect(f).not.toHaveBeenCalled();
  });

  it('refreshes shortly before expiry and stores the rotated tokens', async () => {
    const kv = signedIn({ expiresAt: NOW + 30_000 });
    const f = vi.fn().mockResolvedValue(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }));
    expect(await getAccessToken({ kv, fetch: f, now: () => NOW })).toBe('access-2');
    const s = await loadState(kv);
    expect(s.tokens).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2', scopes: ['openid', DIRECT_SCOPE] });
    expect(s.account?.clientId).toBe('oaiapp_a');
  });

  it('clears the tokens when the refresh token is dead, but not on a network failure', async () => {
    const dead = signedIn({ expiresAt: 0 });
    await expect(getAccessToken({ kv: dead, fetch: vi.fn().mockResolvedValue(json({ error: 'invalid_grant' }, 400)), now: () => NOW })).rejects.toMatchObject({ code: 'not-signed-in' });
    expect((await loadState(dead)).tokens).toBeUndefined();
    expect((await loadState(dead)).account?.clientId).toBe('oaiapp_a');

    const flaky = signedIn({ expiresAt: 0 });
    await expect(getAccessToken({ kv: flaky, fetch: vi.fn().mockRejectedValue(new TypeError('offline')), now: () => NOW })).rejects.toMatchObject({ code: 'network' });
    expect((await loadState(flaky)).tokens?.refreshToken).toBe('refresh-1');
  });

  it.each([
    ['erased', 'new tokens'],
    ['erased', 'a dead refresh token'],
    ['replaced', 'new tokens'],
    ['replaced', 'a dead refresh token'],
  ])('writes nothing when the sign-in was %s before OpenAI answers with %s', async (change, answer) => {
    const kv = signedIn({ expiresAt: NOW });
    const after = change === 'erased' ? {} : signedIn({ refreshToken: 'refresh-other' }).data;
    const f = vi.fn(async () => {
      delete kv.data[STORAGE_KEY];
      Object.assign(kv.data, structuredClone(after));
      return answer === 'new tokens' ? json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }) : json({ error: 'invalid_grant' }, 400);
    });
    const result = await getAccessToken({ kv, fetch: f, now: () => NOW }).catch((e) => e);
    expect(kv.data).toEqual(after);
    expect(STORAGE_KEY in kv.data).toBe(change === 'replaced');
    expect(result).toMatchObject({ code: 'not-signed-in' });
  });

  it('asks for a sign-in when signed out, and refuses without the plan scope', async () => {
    await expect(getAccessToken({ kv: memoryKV(), now: () => NOW })).rejects.toMatchObject({ code: 'not-signed-in' });
    await expect(getAccessToken({ kv: signedIn({ scopes: ['openid'] }), now: () => NOW })).rejects.toMatchObject({ code: 'plan-not-enabled' });
  });
});

describe('signOut', () => {
  it('revokes the refresh token and drops every token, keeping the registration', async () => {
    const kv = signedIn();
    const f = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    const out = await signOut({ kv, fetch: f });
    expect(out).toEqual({ revoked: true, status: { signedIn: false, planEnabled: false } });
    expect(f).toHaveBeenCalledTimes(1);
    // The token goes to OpenAI's address and nowhere it points to.
    expect(f.mock.calls[0]![1]).toMatchObject({ redirect: 'error' });
    expect(JSON.stringify(kv.data)).not.toContain('refresh-1');
    expect(JSON.stringify(kv.data)).not.toContain('access-1');
    expect((await loadState(kv)).hostId).toBe(HOST);
    expect((await loadState(kv)).account).toEqual({ clientId: 'oaiapp_a' });
  });

  it('does not let a stalled refresh keep the user signed in', async () => {
    vi.useFakeTimers();
    try {
      const kv = signedIn({ expiresAt: NOW });
      const hang: typeof fetch = (_u, init) => new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('t', 'AbortError'))));
      const refresh = getAccessToken({ kv, fetch: hang, now: () => NOW });
      const caught = refresh.catch((e) => e);
      const out = signOut({ kv, fetch: hang });
      await vi.advanceTimersByTimeAsync(40_000);
      expect(await caught).toBeDefined();
      await out;
      expect((await loadState(kv)).tokens).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not wait on a refresh whose reply stalls after the headers', async () => {
    vi.useFakeTimers();
    try {
      const kv = signedIn({ expiresAt: NOW });
      // Headers arrive at once; the body only ends when the request is aborted.
      const halfReply: typeof fetch = async (_u, init) =>
        new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener('abort', () => c.error(new DOMException('t', 'AbortError'))) }), { status: 200 });
      const refresh = getAccessToken({ kv, fetch: halfReply, now: () => NOW }).catch((e) => e);
      const out = signOut({ kv, fetch: vi.fn().mockResolvedValue(new Response('', { status: 200 })) });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await refresh).toMatchObject({ code: 'failed' });
      expect((await out).status.signedIn).toBe(false);
      expect((await loadState(kv)).tokens).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it('removes the tokens even when revocation never answers', async () => {
    vi.useFakeTimers();
    try {
      const kv = signedIn();
      const hang: typeof fetch = (_u, init) => new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('t', 'TimeoutError'))));
      const pending = signOut({ kv, fetch: hang });
      await vi.advanceTimersByTimeAsync(0);
      expect((await loadState(kv)).tokens).toBeUndefined();
      await vi.advanceTimersByTimeAsync(20_000);
      expect((await pending).revoked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still signs out here when OpenAI cannot be reached, and says it was not revoked', async () => {
    const kv = signedIn();
    const f = vi.fn().mockRejectedValue(new TypeError('offline'));
    expect((await signOut({ kv, fetch: f })).revoked).toBe(false);
    expect(f).toHaveBeenCalledTimes(2);
    expect((await loadState(kv)).tokens).toBeUndefined();
  });
});

describe('sign-in flow', () => {
  type Updated = Parameters<TabsApi['onUpdated']['addListener']>[0];
  type Removed = Parameters<TabsApi['onRemoved']['addListener']>[0];

  /** A stand-in for chrome.tabs. `answer` plays OpenAI's redirect; it is called with the authorize URL. */
  function fakeTabs(answer: (authorizeUrl: URL, fire: (id: number, change: { url?: string }) => void, close: (id: number) => void) => void) {
    const updated = new Set<Updated>();
    const removed = new Set<Removed>();
    const tabs = {
      opened: [] as string[],
      closed: [] as number[],
      create: vi.fn(async ({ url }: { url: string; active: boolean }) => {
        tabs.opened.push(url);
        queueMicrotask(() => setTimeout(() => answer(new URL(url), (id, change) => [...updated].forEach((l) => l(id, change, { url: change.url })), (id) => [...removed].forEach((l) => l(id))), 0));
        return { id: 7 };
      }),
      remove: vi.fn(async (id: number) => void tabs.closed.push(id)),
      onUpdated: { addListener: (fn: Updated) => updated.add(fn), removeListener: (fn: Updated) => updated.delete(fn) },
      onRemoved: { addListener: (fn: Removed) => removed.add(fn), removeListener: (fn: Removed) => removed.delete(fn) },
      listeners: () => updated.size + removed.size,
    };
    return tabs;
  }

  async function harness() {
    const { jwks, sign } = await signer();
    const kv = memoryKV();
    let issued = 'oaiapp_issued';
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = Object.fromEntries((init!.body as URLSearchParams).entries());
      const idToken = await sign({ aud: body.client_id, sub: 'user-1', email: 'me@example.com', nonce: lastNonce, exp: NOW / 1000 + 600 });
      return json({ access_token: 'access-1', refresh_token: 'refresh-1', id_token: idToken, expires_in: 3600, scope: `openid profile email offline_access ${DIRECT_SCOPE}` });
    });
    let lastNonce = '';
    const deps = (tabs: ReturnType<typeof fakeTabs>, extra = {}) => ({ kv, fetch: fetchMock as unknown as typeof fetch, now: () => NOW, tabs, inUse: async () => false, jwks, ...extra });
    return { kv, fetchMock, deps, nonce: (n: string) => (lastNonce = n), issued: () => issued, setIssued: (v: string) => (issued = v) };
  }

  it('opens the authorize URL, captures the loopback redirect, closes the tab and exchanges with the in-memory verifier', async () => {
    const h = await harness();
    const tabs = fakeTabs((url, fire) => {
      h.nonce(url.searchParams.get('nonce')!);
      const redirect = new URL(url.searchParams.get('redirect_uri')!);
      redirect.search = new URLSearchParams({ code: 'the-code', state: url.searchParams.get('state')!, client_id: 'oaiapp_issued' }).toString();
      fire(7, { url: redirect.toString() });
    });
    const status = await signIn(h.deps(tabs));

    expect(status).toEqual({ signedIn: true, email: 'me@example.com', planEnabled: true });
    const authorize = new URL(tabs.opened[0]!);
    expect(authorize.origin + authorize.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
    expect(authorize.searchParams.get('client_id')).toBe('dynamic_agent_client');
    expect(authorize.searchParams.get('redirect_uri')).toBe(redirectUriFor(1455));
    expect(tabs.closed).toEqual([7]);
    expect(tabs.listeners()).toBe(0);

    const [url, init] = h.fetchMock.mock.calls[0]!;
    expect(url).toBe('https://auth.openai.com/api/accounts/oauth/token');
    const body = Object.fromEntries((init!.body as URLSearchParams).entries());
    expect(body).toMatchObject({ grant_type: 'authorization_code', client_id: 'oaiapp_issued', code: 'the-code', redirect_uri: redirectUriFor(1455) });
    // The verifier is the one whose challenge went out in the authorize URL.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.code_verifier));
    expect(Buffer.from(digest).toString('base64url')).toBe(authorize.searchParams.get('code_challenge'));

    const saved = await loadState(h.kv);
    expect(saved.account).toMatchObject({ clientId: 'oaiapp_issued', email: 'me@example.com', subject: 'user-1' });
    expect(saved.account?.clientId).not.toBe('dynamic_agent_client');
    expect(saved.hostId).toBe(authorize.searchParams.get('ext_agent_host_id'));
    expect(JSON.stringify(h.kv.data)).not.toContain('the-code');
    expect(JSON.stringify(h.kv.data)).not.toContain(body.code_verifier);
  });

  it('reuses the issued client id and hints on the next sign-in', async () => {
    const h = await harness();
    await writeState(() => ({ hostId: HOST, account: { clientId: 'oaiapp_issued', email: 'me@example.com', subject: 'user-1' }, tokens: tokens({ idToken: 'old-id-token' }) }), h.kv);
    const tabs = fakeTabs((url, fire) => {
      h.nonce(url.searchParams.get('nonce')!);
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c2&state=${url.searchParams.get('state')}` });
    });
    await signIn(h.deps(tabs));
    const q = new URL(tabs.opened[0]!).searchParams;
    expect(q.get('client_id')).toBe('oaiapp_issued');
    expect(q.has('agent_name_hint')).toBe(false);
    expect(q.get('ext_agent_host_id')).toBe(HOST);
    expect(q.get('id_token_hint')).toBe('old-id-token');
    expect(q.get('login_hint')).toBe('me@example.com');
  });

  it('ignores a redirect with the wrong state, and exchanges nothing', async () => {
    const h = await harness();
    const tabs = fakeTabs((url, fire) => fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=evil&state=forged&client_id=oaiapp_issued` }));
    await expect(signIn(h.deps(tabs))).rejects.toMatchObject({ code: 'state-mismatch' });
    expect(h.fetchMock).not.toHaveBeenCalled();
    expect(tabs.closed).toEqual([7]);
  });

  it('reports a cancel when the tab is closed, and when the user declines', async () => {
    const h = await harness();
    const closed = fakeTabs((_u, _f, close) => close(7));
    await expect(signIn(h.deps(closed))).rejects.toMatchObject({ code: 'cancelled' });
    expect(closed.listeners()).toBe(0);

    const declined = fakeTabs((url, fire) => fire(7, { url: `${url.searchParams.get('redirect_uri')}?error=access_denied&state=${url.searchParams.get('state')}` }));
    await expect(signIn(h.deps(declined))).rejects.toMatchObject({ code: 'cancelled' });
    expect(h.fetchMock).not.toHaveBeenCalled();
  });

  it('ignores other tabs and other navigations in the sign-in tab', async () => {
    const h = await harness();
    const tabs = fakeTabs((url, fire) => {
      h.nonce(url.searchParams.get('nonce')!);
      fire(99, { url: `${url.searchParams.get('redirect_uri')}?code=other-tab&state=${url.searchParams.get('state')}&client_id=oaiapp_issued` });
      fire(7, { url: 'https://auth.openai.com/log-in' });
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=real&state=${url.searchParams.get('state')}&client_id=oaiapp_issued` });
    });
    await signIn(h.deps(tabs));
    expect(Object.fromEntries((h.fetchMock.mock.calls[0]![1]!.body as URLSearchParams).entries()).code).toBe('real');
  });

  it('times out and closes the tab', async () => {
    const h = await harness();
    const tabs = fakeTabs(() => {});
    await expect(signIn(h.deps(tabs, { timeoutMs: 20 }))).rejects.toMatchObject({ code: 'timeout' });
    expect(tabs.closed).toEqual([7]);
  });

  it('rejects an ID token with the wrong nonce and stores nothing', async () => {
    const h = await harness();
    const tabs = fakeTabs((url, fire) => {
      h.nonce('not-the-nonce');
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c&state=${url.searchParams.get('state')}&client_id=oaiapp_issued` });
    });
    await expect(signIn(h.deps(tabs))).rejects.toMatchObject({ code: 'invalid-id-token' });
    expect((await loadState(h.kv)).tokens).toBeUndefined();
  });

  it('refuses a different account than the one connected', async () => {
    const h = await harness();
    await writeState(() => ({ hostId: HOST, account: { clientId: 'oaiapp_issued', subject: 'someone-else' }, tokens: tokens() }), h.kv);
    const tabs = fakeTabs((url, fire) => {
      h.nonce(url.searchParams.get('nonce')!);
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c&state=${url.searchParams.get('state')}` });
    });
    await expect(signIn(h.deps(tabs))).rejects.toMatchObject({ code: 'account-mismatch' });
    expect((await loadState(h.kv)).account?.subject).toBe('someone-else');
  });

  /** OpenAI hands out tokens, and then something goes wrong. Resolves to the error and the refresh tokens it was asked to revoke. */
  async function failing(over: Partial<Record<string, (init?: RequestInit) => Promise<Response>>>, nonce?: string) {
    const h = await harness();
    const revoked: (string | null)[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      if (url === REVOKE_URL) {
        revoked.push(new URLSearchParams(String(init?.body)).get('token'));
        return new Response('');
      }
      return over[url] ? over[url](init) : url === JWKS_URL ? json((await signer()).jwks) : h.fetchMock(url, init);
    }) as typeof fetch;
    const tabs = fakeTabs((url, fire) => {
      h.nonce(nonce ?? url.searchParams.get('nonce')!);
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c&state=${url.searchParams.get('state')}&client_id=oaiapp_issued` });
    });
    const run = (extra = {}) => signIn(h.deps(tabs, { fetch: f, ...extra })).then(() => undefined, (e) => e);
    return { ...h, f, run, revoked };
  }
  /** Never answers, and ends only when the request is aborted. */
  const stalled = (init?: RequestInit) => new Promise<Response>((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)));
  const stalledBody = async (init?: RequestInit) =>
    new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener('abort', () => c.error(init.signal!.reason)) }));

  it.each([
    ['there is no ID token', 'invalid-id-token', { [TOKEN_URL]: async () => json({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 }) }, {}],
    ['the signing keys fail to load', 'network', { [JWKS_URL]: async () => { throw new TypeError('offline'); } }, { keys: true }],
    ['the ID token fails its check', 'invalid-id-token', {}, { nonce: 'not-the-nonce' }],
    ['the account is another one', 'account-mismatch', {}, { subject: 'someone-else' }],
  ] as [string, string, Parameters<typeof failing>[0], { keys?: boolean; nonce?: string; subject?: string }][])('ends the new sign-in at OpenAI when %s', async (_, code, over, { keys, nonce, subject }) => {
    const h = await failing(over, nonce);
    if (subject) await writeState(() => ({ hostId: HOST, account: { clientId: 'oaiapp_issued', subject } }), h.kv);
    expect(await h.run(keys && { jwks: jwksLoader(h.f) })).toMatchObject({ code });
    await vi.waitFor(() => expect(h.revoked).toEqual(['refresh-1']));
    expect((await loadState(h.kv)).tokens).toBeUndefined();
  });

  it.each([
    ['the code exchange', TOKEN_URL, 'failed', []],
    ['the signing keys', JWKS_URL, 'network', ['refresh-1']],
  ])('gives up on %s when OpenAI stalls, before or after its headers', async (_, url, code, revoked) => {
    for (const stall of [stalled, stalledBody]) {
      const asked = vi.fn(stall);
      const h = await failing({ [url]: asked });
      vi.useFakeTimers();
      // Fake timers leave AbortSignal.timeout alone.
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        const ctl = new AbortController();
        setTimeout(() => ctl.abort(new DOMException('t', 'TimeoutError')), ms);
        return ctl.signal;
      });
      try {
        let ended: unknown;
        void h.run({ jwks: jwksLoader(h.f) }).then((e) => (ended = e));
        await vi.waitFor(() => expect(asked).toHaveBeenCalled());
        await vi.advanceTimersByTimeAsync(14_000);
        expect(ended).toBeUndefined();
        await vi.advanceTimersByTimeAsync(2_000);
        expect(ended).toMatchObject({ code });
        expect(h.revoked).toEqual(revoked);
      } finally {
        timeout.mockRestore();
        vi.useRealTimers();
      }
    }
  });

  it('lets a different account sign in after sign-out', async () => {
    const h = await harness();
    await writeState(() => ({ hostId: HOST, account: { clientId: 'oaiapp_issued', subject: 'someone-else' }, tokens: tokens() }), h.kv);
    await signOut({ kv: h.kv, fetch: vi.fn().mockResolvedValue(new Response('', { status: 200 })) });
    const tabs = fakeTabs((url, fire) => {
      h.nonce(url.searchParams.get('nonce')!);
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c&state=${url.searchParams.get('state')}` });
    });
    await expect(signIn(h.deps(tabs))).resolves.toMatchObject({ signedIn: true });
  });

  it('does not sign the user back in when they signed out while the sign-in was open', async () => {
    const h = await harness();
    const tabs = fakeTabs((url, fire) => {
      h.nonce(url.searchParams.get('nonce')!);
      void signOut({ kv: h.kv, fetch: vi.fn().mockResolvedValue(new Response('', { status: 200 })) }).then(() =>
        fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c&state=${url.searchParams.get('state')}` }),
      );
    });
    await expect(signIn(h.deps(tabs))).rejects.toMatchObject({ code: 'cancelled' });
    expect((await loadState(h.kv)).tokens).toBeUndefined();
  });

  it('stops a sign-in that is still waiting for the user when they sign out', async () => {
    const h = await harness();
    const tabs = fakeTabs(() => {});
    const pending = signIn(h.deps(tabs, { timeoutMs: 60_000 }));
    const settled = expect(pending).rejects.toMatchObject({ code: 'cancelled' });
    await vi.waitFor(() => expect(tabs.opened).toHaveLength(1));
    await signOut({ kv: h.kv, fetch: vi.fn().mockResolvedValue(new Response('', { status: 200 })) });
    await settled;
    expect(tabs.closed).toEqual([7]);
    expect(tabs.listeners()).toBe(0);
  });

  it('opens no tab when the user signed out while a port was being chosen', async () => {
    const h = await harness();
    const tabs = fakeTabs(() => {});
    let free!: (busy: boolean) => void;
    const inUse = vi.fn(() => new Promise<boolean>((ok) => (free = ok)));
    const settled = expect(signIn(h.deps(tabs, { inUse, timeoutMs: 20 }))).rejects.toMatchObject({ code: 'cancelled' });
    await vi.waitFor(() => expect(inUse).toHaveBeenCalled());
    await signOut({ kv: h.kv, fetch: vi.fn() });
    free(false);
    await settled;
    expect(tabs.opened).toEqual([]);
    expect(tabs.listeners()).toBe(0);
  });

  it('closes a tab that opens only after the user signed out', async () => {
    const h = await harness();
    const tabs = fakeTabs(() => {});
    let opened!: (tab: { id: number }) => void;
    tabs.create.mockImplementation(() => new Promise((ok) => (opened = ok)));
    const settled = expect(signIn(h.deps(tabs))).rejects.toMatchObject({ code: 'cancelled' });
    await vi.waitFor(() => expect(tabs.create).toHaveBeenCalled());
    await signOut({ kv: h.kv, fetch: vi.fn() });
    await settled;
    expect(tabs.closed).toEqual([]);
    opened({ id: 7 });
    await vi.waitFor(() => expect(tabs.closed).toEqual([7]));
  });

  it('does not report the plan as usable when the scope was not granted', async () => {
    const { jwks, sign } = await signer();
    const kv = memoryKV();
    let nonce = '';
    const f = vi.fn(async () => json({ access_token: 'a', refresh_token: 'r', id_token: await sign({ aud: 'oaiapp_issued', sub: 'u', nonce, exp: NOW / 1000 + 600 }), expires_in: 60, scope: 'openid email' }));
    const tabs = fakeTabs((url, fire) => {
      nonce = url.searchParams.get('nonce')!;
      fire(7, { url: `${url.searchParams.get('redirect_uri')}?code=c&state=${url.searchParams.get('state')}&client_id=oaiapp_issued` });
    });
    const status = await signIn({ kv, fetch: f as unknown as typeof fetch, now: () => NOW, tabs, inUse: async () => false, jwks });
    expect(status).toMatchObject({ signedIn: true, planEnabled: false });
  });

  it('skips a busy port and aborts with a clear error when all are busy', async () => {
    expect(await pickPort(async (p) => p === 1455)).toBe(1456);
    await expect(pickPort(async () => true)).rejects.toMatchObject({ code: 'port-busy' });
  });
});

describe('inference', () => {
  it('posts to the Responses API with the OAuth access token as the bearer, store:false and stream:true', async () => {
    const f = vi.fn().mockResolvedValue(sse([{ type: 'response.output_text.delta', delta: 'He' }, { type: 'response.output_text.delta', delta: 'llo' }, { type: 'response.completed' }]));
    const out = await complete('gpt-6.1-sol', 'be brief', 'hi', {}, { kv: signedIn(), fetch: f, now: () => NOW });
    expect(out).toBe('Hello');
    expect(f.mock.calls[0]![0]).toBe('https://api.openai.com/v1/responses');
    const init = f.mock.calls[0]![1];
    expect(init.headers.authorization).toBe('Bearer access-1');
    expect(init.headers).not.toHaveProperty('x-api-key');
    const body = JSON.parse(init.body);
    expect(body).toEqual({ model: 'gpt-6.1-sol', instructions: 'be brief', input: [{ role: 'user', content: 'hi' }], store: false, stream: true });
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('max_output_tokens');
  });

  it('lists only the models the account can pick', async () => {
    const f = vi.fn().mockResolvedValue(json({ models: [{ slug: 'a', visibility: 'list' }, { slug: 'b', visibility: 'hide' }, { slug: 'c', visibility: 'list' }] }));
    expect(await listChatGptModels({ kv: signedIn(), fetch: f, now: () => NOW })).toEqual(['a', 'c']);
    expect(f.mock.calls[0]![0]).toBe('https://api.openai.com/v1/models');
    expect(pickModel(['x', 'gpt-6.1-sol'], 'nope')).toBe('gpt-6.1-sol');
    expect(pickModel(['x', 'y'], 'y')).toBe('y');
    expect(pickModel(['x', 'y'])).toBe('x');
    expect(pickModel([], undefined)).toBe('gpt-6.1-sol');
  });

  it.each(['erased', 'signed out'])('asks for no models when the sign-in was %s while its token was read', async (how) => {
    const kv = signedIn();
    const read = kv.get.bind(kv);
    // Gone just after the first read, which still finds the token. Nothing tells this request.
    vi.spyOn(kv, 'get').mockImplementationOnce(async (key) => {
      const found = await read(key);
      if (how === 'erased') delete kv.data[STORAGE_KEY];
      else kv.data[STORAGE_KEY] = { hostId: HOST, account: { clientId: 'oaiapp_a' } };
      return found;
    });
    const f = vi.fn().mockResolvedValue(json({ models: [] }));
    await expect(listChatGptModels({ kv, fetch: f, now: () => NOW })).rejects.toMatchObject({ code: 'not-signed-in' });
    expect(f).not.toHaveBeenCalled();
  });

  it('fails a stream that never completes or says it failed', async () => {
    await expect(readResponse(sse([{ type: 'response.output_text.delta', delta: 'x' }]))).rejects.toThrow(/ended early/);
    await expect(readResponse(sse([{ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }]))).rejects.toMatchObject({ code: 'usage-limit', status: 429 });
    await expect(readResponse(sse([{ type: 'response.incomplete' }]))).rejects.toThrow(/stopped/);
  });

  it('maps the documented plan errors to plain messages', () => {
    expect(responseError(403, { error: { code: 'subscription_sharing_user_not_eligible' } })).toMatchObject({ code: 'not-eligible' });
    expect(responseError(429, { error: { code: 'subscription_sharing_usage_limit_exceeded' } }, '120')).toMatchObject({ code: 'usage-limit', retryAfterSec: 120 });
    expect(responseError(503, {})).toMatchObject({ code: 'unavailable' });
    expect(responseError(401, {})).toMatchObject({ code: 'rejected' });
    expect(responseError(403, { detail: 'blocked' })).toMatchObject({ code: 'failed' });
  });

  it('the ChatGPT provider uses the sign-in, while an API-key provider uses its key', async () => {
    vi.stubGlobal('chrome', { storage: { local: signedIn({ expiresAt: Date.now() + 3_600_000 }) } });
    const f = vi.fn()
      .mockResolvedValueOnce(sse([{ type: 'response.output_text.delta', delta: 'ok' }, { type: 'response.completed' }]))
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) });
    vi.stubGlobal('fetch', f);
    await createProvider({ kind: 'chatgpt', account: 'me@example.com' }).complete('s', 'u');
    await createProvider({ kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-key', model: 'm' }).complete('s', 'u');
    expect(f.mock.calls[0]![0]).toBe('https://api.openai.com/v1/responses');
    expect(f.mock.calls[0]![1].headers.authorization).toBe('Bearer access-1');
    expect(f.mock.calls[1]![0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(f.mock.calls[1]![1].headers.authorization).toBe('Bearer sk-key');
  });

  it('puts a response schema in the instructions, since the plan flow has no format setting', async () => {
    vi.stubGlobal('chrome', { storage: { local: signedIn({ expiresAt: Date.now() + 3_600_000 }) } });
    const f = vi.fn().mockResolvedValue(sse([{ type: 'response.output_text.delta', delta: '{}' }, { type: 'response.completed' }]));
    vi.stubGlobal('fetch', f);
    await createProvider({ kind: 'chatgpt', account: 'a' }).complete('sys', 'u', { schema: { type: 'object', properties: { a: { type: 'string' } } } });
    const body = JSON.parse(f.mock.calls[0]![1].body);
    expect(body.instructions).toContain('sys');
    expect(body.instructions).toContain('"properties"');
    expect(body.text).toBeUndefined();
  });

  it('turns a ChatGPT error into a provider error that keeps the rate-limit hints', async () => {
    vi.stubGlobal('chrome', { storage: { local: signedIn({ expiresAt: Date.now() + 3_600_000 }) } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, 429, { 'retry-after': '90' })));
    await expect(createProvider({ kind: 'chatgpt', account: 'a' }).complete('s', 'u')).rejects.toMatchObject({ status: 429, retryAfterSec: 90 });
  });
});

describe('settings', () => {
  it('counts ChatGPT as configured only once signed in', () => {
    expect(isConfigured({ ...DEFAULT_SETTINGS, provider: { kind: 'chatgpt' } })).toBe(false);
    expect(isConfigured({ ...DEFAULT_SETTINGS, provider: { kind: 'chatgpt', account: 'me@example.com' } })).toBe(true);
    expect(connState({ kind: 'chatgpt' }, null)).toBe('needs-signin');
    expect(connState({ kind: 'chatgpt', account: 'a' }, null)).toBe('untested');
  });

  it('switches to ChatGPT keeping the old provider, and signing out leaves ChatGPT unconnected', () => {
    const gemini = { kind: 'gemini' as const, apiKey: 'k', model: 'm' };
    const s = { ...DEFAULT_SETTINGS, provider: gemini };
    const patch = useChatGpt(s, 'me@example.com');
    expect(patch.provider).toMatchObject({ kind: 'chatgpt', account: 'me@example.com' });
    expect(patch.savedProviders).toMatchObject({ gemini });
    const after = signedOutPatch({ ...s, ...patch } as typeof s);
    expect(after.provider).toMatchObject({ kind: 'chatgpt', account: undefined });
    expect(after.provider).not.toHaveProperty('apiKey');
  });

  it('never stores a token in settings', () => {
    expect(JSON.stringify(useChatGpt({ ...DEFAULT_SETTINGS }, 'me@example.com'))).not.toMatch(/access|refresh|token/i);
  });
});

describe('copy', async () => {
  const copy = await import('../src/core/chatgpt/copy');

  it('calls only the real sign-in "Continue with ChatGPT"', () => {
    expect(copy.SIGN_IN_LABEL).toBe('Continue with ChatGPT');
    expect(PROVIDERS.chatgpt.needsKey).toBe(false);
    expect(PROVIDERS.chatgpt.needsSignIn).toBe(true);
  });

  it('never calls an API key a ChatGPT sign-in', () => {
    for (const text of [copy.API_KEY_TITLE, copy.API_KEY_DESC, copy.API_KEY_CREATE, PROVIDERS['openai-compatible'].blurb, PROVIDERS['openai-compatible'].label]) {
      expect(text).not.toMatch(/sign[ -]?in with chatgpt|continue with chatgpt/i);
    }
    expect(copy.API_KEY_DESC).toMatch(/separate from a ChatGPT plan/);
    expect(copy.OTHER_WAYS).toBe('Other ways to connect');
  });

  it('keeps the welcome step and settings on the shared sign-in, with the key under Other ways to connect', async () => {
    const { readFile } = await import('node:fs/promises');
    const ai = await readFile(new URL('../entrypoints/welcome/AiStep.tsx', import.meta.url), 'utf8');
    const conn = await readFile(new URL('../entrypoints/options/Connection.tsx', import.meta.url), 'utf8');
    for (const src of [ai, conn]) {
      expect(src).toContain('<ChatGptSignIn');
      expect(src).toContain('OTHER_WAYS');
    }
    // The key field sits after the "Other ways to connect" summary, never before it.
    expect(ai.indexOf('KeyField id={`${uid}-gptkey`}')).toBeGreaterThan(ai.indexOf('<summary>{OTHER_WAYS}'));
    expect(ai.indexOf('<ChatGptSignIn')).toBeLessThan(ai.indexOf('<summary>{OTHER_WAYS}'));
  });
});

it.each(['refresh', 'models'])('preserves caller cancellation through the %s response body', async op => {
  const ctl = new AbortController();
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  const kv = signedIn({ expiresAt: op === 'refresh' ? NOW : NOW + 3_600_000 });
  const deps = { kv, now: () => NOW, signal: ctl.signal, fetch: async (_url: RequestInfo | URL, init?: RequestInit) =>
    new Response(new ReadableStream({ start(stream) {
      init?.signal?.addEventListener('abort', () => stream.error(init.signal!.reason));
      started();
    } })) };
  const result = op === 'refresh' ? getAccessToken(deps) : listChatGptModels(deps);
  await reading;
  ctl.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect((await loadState(kv)).tokens?.refreshToken).toBe('refresh-1');
});

it('assigns different revisions to successive accounts without email addresses', async () => {
  const { providerRevision } = await import('../src/core/storage');
  const a = useChatGpt(DEFAULT_SETTINGS, undefined).provider!;
  const b = useChatGpt(DEFAULT_SETTINGS, undefined).provider!;
  expect(a.account).toBe(b.account);
  expect(await providerRevision(a)).not.toBe(await providerRevision(b));
});

it('finishes a sign-in refresh when the request that needed it is cancelled', async () => {
  const ctl = new AbortController();
  const kv = signedIn({ expiresAt: NOW });
  let answer!: () => void;
  const f = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    answer = () => resolve(json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }));
  }));
  const reply = complete('gpt-6.1-sol', 's', 'u', { signal: ctl.signal }, { kv, fetch: f, now: () => NOW });
  await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
  ctl.abort();
  answer();
  await expect(reply).rejects.toMatchObject({ name: 'AbortError' });
  expect((await loadState(kv)).tokens?.refreshToken).toBe('refresh-2');
  expect(f).toHaveBeenCalledTimes(1);
  // One cancelled before it begins starts no refresh at all.
  const idle = vi.fn();
  await expect(complete('gpt-6.1-sol', 's', 'u', { signal: ctl.signal }, { kv: signedIn({ expiresAt: NOW }), fetch: idle, now: () => NOW })).rejects.toMatchObject({ name: 'AbortError' });
  expect(idle).not.toHaveBeenCalled();
});
