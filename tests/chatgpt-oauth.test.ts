import { describe, expect, it, vi } from 'vitest';
import {
  AUTHORIZE_URL, DIRECT_SCOPE, REGISTRATION_CLIENT_ID, RESOURCE, SCOPES, TOKEN_URL, ChatGptError,
  buildAuthorizeUrl, exchangeCode, isCallback, isHostId, newAttempt, newHostId, parseCallback, pkceChallenge,
  randomToken, redirectUriFor, refreshTokens, revokeRefreshToken, verifyIdToken, type Attempt, type TokenSet,
} from '../src/core/chatgpt/oauth';
import { ensureHostId, loadState, STORAGE_KEY, statusOf, withoutTokens, writeState } from '../src/core/chatgpt/store';
import { json, memoryKV, signer } from './helpers/chatgpt';

const attempt: Attempt = { state: 'st', nonce: 'no', verifier: 'ver', challenge: 'chal' };
const redirectUri = redirectUriFor(1455);
const params = (url: string) => new URL(url).searchParams;

describe('host id', () => {
  it('is a urn:uuid v4', () => {
    expect(newHostId()).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(isHostId(newHostId())).toBe(true);
    expect(isHostId('urn:uuid:not-a-uuid')).toBe(false);
    expect(isHostId('00000000-0000-4000-8000-000000000000')).toBe(false);
  });

  it('is saved before the first sign-in and reused after', async () => {
    const kv = memoryKV();
    const make = vi.fn(() => 'urn:uuid:11111111-1111-4111-8111-111111111111');
    expect(await ensureHostId(kv, make)).toBe('urn:uuid:11111111-1111-4111-8111-111111111111');
    expect(await ensureHostId(kv, make)).toBe('urn:uuid:11111111-1111-4111-8111-111111111111');
    expect(make).toHaveBeenCalledTimes(1);
    expect((kv.data[STORAGE_KEY] as { hostId: string }).hostId).toBe('urn:uuid:11111111-1111-4111-8111-111111111111');
  });

  it('replaces a stored value that is not a valid host id', async () => {
    const kv = memoryKV({ [STORAGE_KEY]: { hostId: 'garbage' } });
    expect(isHostId(await ensureHostId(kv))).toBe(true);
  });
});

describe('PKCE and attempts', () => {
  it('derives the S256 challenge from RFC 7636', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('makes fresh state, nonce and verifier each time, with the matching challenge', async () => {
    const a = await newAttempt();
    const b = await newAttempt();
    for (const k of ['state', 'nonce', 'verifier'] as const) expect(a[k]).not.toBe(b[k]);
    expect(a.verifier.length).toBeGreaterThanOrEqual(43);
    expect(a.challenge).toBe(await pkceChallenge(a.verifier));
    expect(a.state).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('takes its randomness from the crypto it is given', async () => {
    const getRandomValues = vi.fn(<T extends ArrayBufferView>(a: T) => {
      new Uint8Array(a.buffer).fill(7);
      return a;
    });
    const t = randomToken(4, { getRandomValues } as unknown as Crypto);
    expect(t).toBe('BwcHBw');
    const a = await newAttempt({ getRandomValues, subtle: crypto.subtle } as unknown as Crypto);
    expect(getRandomValues).toHaveBeenCalledTimes(4);
    expect(a.state).toBe(a.nonce);
  });
});

describe('authorize URL', () => {
  const hostId = 'urn:uuid:11111111-1111-4111-8111-111111111111';

  it('registers on the first sign-in with the dynamic client and the agent name', () => {
    const q = params(buildAuthorizeUrl({ hostId, redirectUri, attempt }));
    expect(buildAuthorizeUrl({ hostId, redirectUri, attempt }).startsWith(AUTHORIZE_URL)).toBe(true);
    expect(q.get('client_id')).toBe(REGISTRATION_CLIENT_ID);
    expect(q.get('agent_name_hint')).toBe('grammarfree');
    expect(q.get('ext_agent_host_id')).toBe(hostId);
    expect(q.get('response_type')).toBe('code');
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:1455/auth/callback');
    expect(q.get('resource')).toBe(RESOURCE);
    expect(q.get('scope')!.split(' ')).toEqual(SCOPES);
    expect(q.get('scope')).toContain(DIRECT_SCOPE);
    expect(q.get('state')).toBe('st');
    expect(q.get('nonce')).toBe('no');
    expect(q.get('code_challenge')).toBe('chal');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.has('code_verifier')).toBe(false);
  });

  it('reuses the issued client id and hints later, without the dynamic id or agent name', () => {
    const q = params(buildAuthorizeUrl({ clientId: 'oaiapp_abc', hostId, redirectUri, attempt, idTokenHint: 'idt', loginHint: 'me@example.com' }));
    expect(q.get('client_id')).toBe('oaiapp_abc');
    expect(q.has('agent_name_hint')).toBe(false);
    expect(q.get('id_token_hint')).toBe('idt');
    expect(q.get('login_hint')).toBe('me@example.com');
  });

  it('never sends hints during registration', () => {
    const q = params(buildAuthorizeUrl({ hostId, redirectUri, attempt, idTokenHint: 'idt', loginHint: 'a@b.c' }));
    expect(q.has('id_token_hint')).toBe(false);
    expect(q.has('login_hint')).toBe(false);
  });

  it('uses 127.0.0.1, never localhost', () => {
    for (const port of [1455, 1456, 1457, 1458]) expect(redirectUriFor(port)).toBe(`http://127.0.0.1:${port}/auth/callback`);
  });
});

describe('callback', () => {
  it('recognizes the loopback redirect, including with a different query', () => {
    expect(isCallback('http://127.0.0.1:1455/auth/callback?code=c&state=s', redirectUri)).toBe(true);
    expect(isCallback('http://127.0.0.1:1456/auth/callback?code=c', redirectUri)).toBe(false);
    expect(isCallback('http://localhost:1455/auth/callback?code=c', redirectUri)).toBe(false);
    expect(isCallback('https://auth.openai.com/log-in', redirectUri)).toBe(false);
    expect(isCallback(undefined, redirectUri)).toBe(false);
    expect(isCallback('not a url', redirectUri)).toBe(false);
  });

  it('returns the code and the issued client id on registration', () => {
    expect(parseCallback(`${redirectUri}?code=abc&state=st&client_id=oaiapp_new&scope=openid`, attempt)).toEqual({ code: 'abc', clientId: 'oaiapp_new', scope: 'openid' });
  });

  it('checks state before anything else', () => {
    expect(() => parseCallback(`${redirectUri}?code=abc&state=other&client_id=oaiapp_x`, attempt)).toThrowError(expect.objectContaining({ code: 'state-mismatch' }));
    expect(() => parseCallback(`${redirectUri}?code=abc`, attempt)).toThrowError(expect.objectContaining({ code: 'state-mismatch' }));
    // A wrong state wins over an error parameter, so a forged redirect can't cancel a real attempt.
    expect(() => parseCallback(`${redirectUri}?error=access_denied&state=other`, attempt)).toThrowError(expect.objectContaining({ code: 'state-mismatch' }));
  });

  it('reports a refusal as a cancel', () => {
    expect(() => parseCallback(`${redirectUri}?error=access_denied&state=st`, attempt)).toThrowError(expect.objectContaining({ code: 'cancelled' }));
    expect(() => parseCallback(`${redirectUri}?error=server_error&state=st`, attempt)).toThrowError(expect.objectContaining({ code: 'failed' }));
  });

  it('refuses to register without an issued client id, and never accepts the dynamic one', () => {
    expect(() => parseCallback(`${redirectUri}?code=abc&state=st`, attempt)).toThrowError(expect.objectContaining({ code: 'no-client-id' }));
    expect(() => parseCallback(`${redirectUri}?code=abc&state=st&client_id=${REGISTRATION_CLIENT_ID}`, attempt)).toThrowError(expect.objectContaining({ code: 'no-client-id' }));
  });

  it('rejects an answer for another client once registered', () => {
    expect(parseCallback(`${redirectUri}?code=abc&state=st`, attempt, 'oaiapp_mine').clientId).toBeUndefined();
    expect(() => parseCallback(`${redirectUri}?code=abc&state=st&client_id=oaiapp_other`, attempt, 'oaiapp_mine')).toThrowError(expect.objectContaining({ code: 'client-mismatch' }));
  });
});

describe('token requests', () => {
  const body = (f: ReturnType<typeof vi.fn>, n = 0) => Object.fromEntries((f.mock.calls[n]![1].body as URLSearchParams).entries());

  it('exchanges the code with the verifier and the same redirect URI, and no secret', async () => {
    const f = vi.fn().mockResolvedValue(json({ access_token: 'at', refresh_token: 'rt', id_token: 'it', expires_in: 3600, scope: `openid ${DIRECT_SCOPE}` }));
    const t = await exchangeCode(f, { clientId: 'oaiapp_a', code: 'c', verifier: 'v', redirectUri }, 1_000);
    expect(f.mock.calls[0]![0]).toBe(TOKEN_URL);
    expect(body(f)).toEqual({ grant_type: 'authorization_code', client_id: 'oaiapp_a', code: 'c', code_verifier: 'v', redirect_uri: redirectUri, resource: RESOURCE });
    expect(t).toMatchObject({ accessToken: 'at', refreshToken: 'rt', idToken: 'it', expiresAt: 1_000 + 3_600_000, scopes: ['openid', DIRECT_SCOPE] });
  });

  const previous: TokenSet = { accessToken: 'old', refreshToken: 'rt0', idToken: 'it0', tokenType: 'Bearer', expiresAt: 0, scopes: ['openid', DIRECT_SCOPE], savedAt: 0 };

  it('refreshes, rotating the refresh token and keeping the granted scopes', async () => {
    const f = vi.fn().mockResolvedValue(json({ access_token: 'new', refresh_token: 'rt1', expires_in: 60 }));
    const t = await refreshTokens(f, { clientId: 'oaiapp_a', refreshToken: 'rt0' }, previous, 5);
    expect(body(f)).toEqual({ grant_type: 'refresh_token', client_id: 'oaiapp_a', refresh_token: 'rt0', resource: RESOURCE });
    expect(t).toMatchObject({ accessToken: 'new', refreshToken: 'rt1', idToken: 'it0', scopes: previous.scopes, expiresAt: 5 + 60_000 });
  });

  it('keeps the old refresh token when the reply carries none', async () => {
    const f = vi.fn().mockResolvedValue(json({ access_token: 'new', expires_in: 60 }));
    expect((await refreshTokens(f, { clientId: 'c', refreshToken: 'rt0' }, previous)).refreshToken).toBe('rt0');
  });

  it('calls a dead refresh token invalid-grant, and a server outage unavailable', async () => {
    const dead = vi.fn().mockResolvedValue(json({ error: 'invalid_grant' }, 400));
    await expect(refreshTokens(dead, { clientId: 'c', refreshToken: 'r' }, previous)).rejects.toMatchObject({ code: 'invalid-grant' });
    const down = vi.fn().mockResolvedValue(json({}, 503));
    await expect(refreshTokens(down, { clientId: 'c', refreshToken: 'r' }, previous)).rejects.toMatchObject({ code: 'unavailable' });
    const offline = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(refreshTokens(offline, { clientId: 'c', refreshToken: 'r' }, previous)).rejects.toMatchObject({ code: 'network' });
  });

  it('revokes the refresh token and reports whether OpenAI confirmed', async () => {
    const ok = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    expect(await revokeRefreshToken(ok, { clientId: 'c', refreshToken: 'r' })).toBe(true);
    expect(body(ok)).toEqual({ token: 'r', token_type_hint: 'refresh_token', client_id: 'c' });
    expect(await revokeRefreshToken(vi.fn().mockResolvedValue(new Response('', { status: 500 })), { clientId: 'c', refreshToken: 'r' })).toBe(false);
    expect(await revokeRefreshToken(vi.fn().mockRejectedValue(new Error('x')), { clientId: 'c', refreshToken: 'r' })).toBe(false);
  });
});

describe('ID token', () => {
  const now = 1_700_000_000_000;
  const claims = { aud: 'oaiapp_a', sub: 'user-1', email: 'me@example.com', nonce: 'no', exp: now / 1000 + 600 };

  it('accepts a valid token', async () => {
    const { jwks, sign } = await signer();
    expect(await verifyIdToken(await sign(claims), { clientId: 'oaiapp_a', nonce: 'no', now, jwks })).toMatchObject({ sub: 'user-1', email: 'me@example.com' });
  });

  it('rejects the wrong issuer, audience, nonce, expiry and signature', async () => {
    const { jwks, sign } = await signer();
    const check = (token: string, opts: object = {}) => verifyIdToken(token, { clientId: 'oaiapp_a', nonce: 'no', now, jwks, ...opts });
    await expect(check(await sign({ ...claims, iss: 'https://evil.example' }))).rejects.toThrow(/issuer/);
    await expect(check(await sign({ ...claims, aud: 'oaiapp_other' }))).rejects.toThrow(/audience/);
    await expect(check(await sign({ ...claims, nonce: 'replayed' }))).rejects.toThrow(/nonce/);
    await expect(check(await sign({ ...claims, exp: now / 1000 - 3600 }))).rejects.toThrow(/expired/);
    await expect(check(await sign({ ...claims, sub: '' }))).rejects.toThrow(/subject/);
    const other = await signer();
    await expect(check(await other.sign(claims))).rejects.toThrow(/signature/);
    await expect(check(await sign(claims, { alg: 'none' }))).rejects.toThrow(/algorithm/);
    await expect(check(await sign(claims, { kid: 'unknown' }))).rejects.toThrow(/signing key/);
    await expect(check('a.b')).rejects.toBeInstanceOf(ChatGptError);
  });

  it('does not check the nonce on a refresh, and fetches the keys again for an unknown key id', async () => {
    const { jwks, sign } = await signer('new-key');
    const load = vi.fn(async (refresh?: boolean) => (refresh ? jwks : { keys: [] }));
    const token = await sign({ ...claims, nonce: undefined });
    expect(await verifyIdToken(token, { clientId: 'oaiapp_a', now, jwks: load })).toMatchObject({ sub: 'user-1' });
    expect(load).toHaveBeenCalledWith(true);
  });
});

describe('stored state', () => {
  it('keeps tokens under one key and reports only a status', async () => {
    const kv = memoryKV();
    const tokens: TokenSet = { accessToken: 'at', refreshToken: 'rt', tokenType: 'Bearer', expiresAt: 9, scopes: ['openid', DIRECT_SCOPE], savedAt: 1 };
    await writeState((s) => ({ ...s, hostId: 'urn:uuid:11111111-1111-4111-8111-111111111111', account: { clientId: 'oaiapp_a', email: 'me@example.com' }, tokens }), kv);
    const status = statusOf(await loadState(kv));
    expect(status).toEqual({ signedIn: true, email: 'me@example.com', planEnabled: true });
    expect(JSON.stringify(status)).not.toContain('at');
    expect(Object.keys(kv.data)).toEqual([STORAGE_KEY]);
  });

  it('is not plan-enabled without the direct-use scope', async () => {
    const kv = memoryKV();
    await writeState((s) => ({ ...s, account: { clientId: 'c' }, tokens: { accessToken: 'at', tokenType: 'Bearer', expiresAt: 9, scopes: ['openid'], savedAt: 1 } }), kv);
    expect(statusOf(await loadState(kv))).toMatchObject({ signedIn: true, planEnabled: false });
  });

  it('drops tokens and identity but keeps the host id and registration on sign-out', () => {
    const next = withoutTokens({ hostId: 'h', account: { clientId: 'c', subject: 's', email: 'e@x' }, tokens: { accessToken: 'at', tokenType: 'Bearer', expiresAt: 1, scopes: [], savedAt: 1 } });
    expect(next).toEqual({ hostId: 'h', account: { clientId: 'c' } });
  });

  it('ignores a malformed stored value', async () => {
    expect(await loadState(memoryKV({ [STORAGE_KEY]: 'nope' }))).toEqual({});
    expect((await loadState(memoryKV({ [STORAGE_KEY]: { tokens: { accessToken: 5 } } }))).tokens).toBeUndefined();
  });
});
