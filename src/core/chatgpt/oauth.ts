/*
  Sign in with ChatGPT, the open-source "ChatGPT plan usage" flow:
  https://developers.openai.com/siwc/token-sharing-open-source

  OpenID Connect authorization code with PKCE (S256), no client secret. The
  code_verifier never leaves this extension, so a redirect URL that someone else
  reads (code, state, client_id) cannot be exchanged for tokens. Nothing here
  touches chrome.* or the page: the pieces take fetch, a clock and storage as
  arguments, so tests can drive them.
*/

export const ISSUER = 'https://auth.openai.com';
export const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
export const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
export const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`;
export const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;
export const RESOURCE = 'https://api.openai.com/v1';
/** The entry point for a first sign-in. OpenAI issues the real `oaiapp_` client id on the callback. */
export const REGISTRATION_CLIENT_ID = 'dynamic_agent_client';
export const AGENT_NAME = 'grammarfree';
export const DIRECT_SCOPE = 'chatgpt.tokens.use.direct';
export const SCOPES = ['openid', 'profile', 'email', 'offline_access', 'resource.invoke', DIRECT_SCOPE];
/** Loopback ports tried in order. 1455 first; the next ones only when something else is listening there. */
export const CALLBACK_PORTS = [1455, 1456, 1457, 1458];
export const CALLBACK_PATH = '/auth/callback';
export const redirectUriFor = (port: number) => `http://127.0.0.1:${port}${CALLBACK_PATH}`;

export type ChatGptErrorCode =
  | 'cancelled'
  | 'timeout'
  | 'port-busy'
  | 'state-mismatch'
  | 'no-client-id'
  | 'client-mismatch'
  | 'account-mismatch'
  | 'invalid-grant'
  | 'invalid-id-token'
  | 'not-signed-in'
  | 'plan-not-enabled'
  | 'not-eligible'
  | 'usage-limit'
  | 'unavailable'
  | 'unsupported'
  | 'rejected'
  | 'network'
  | 'failed';

/** Anything that goes wrong signing in or using the plan; the message is safe to show. */
export class ChatGptError extends Error {
  constructor(readonly code: ChatGptErrorCode, message: string, readonly status?: number, readonly retryAfterSec?: number) {
    super(message);
    this.name = 'ChatGptError';
  }
}

// ---- Random values and PKCE ----------------------------------------------------------

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const randomToken = (bytes = 32, crypto: Pick<Crypto, 'getRandomValues'> = globalThis.crypto) =>
  base64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function pkceChallenge(verifier: string, subtle: SubtleCrypto = globalThis.crypto.subtle): Promise<string> {
  return base64url(new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

const UUID_V4 = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isHostId = (v: unknown): v is string => typeof v === 'string' && UUID_V4.test(v);

/** An opaque, stable id for this browser profile: a UUIDv4 URN, with nothing about the user in it. */
export const newHostId = (crypto: Pick<Crypto, 'randomUUID'> = globalThis.crypto) => `urn:uuid:${crypto.randomUUID()}`;

/** One sign-in attempt's secrets. They live in the background worker's memory and nowhere else. */
export interface Attempt {
  state: string;
  nonce: string;
  verifier: string;
  challenge: string;
}

export async function newAttempt(crypto: Crypto = globalThis.crypto): Promise<Attempt> {
  const verifier = randomToken(48, crypto);
  return { state: randomToken(32, crypto), nonce: randomToken(32, crypto), verifier, challenge: await pkceChallenge(verifier, crypto.subtle) };
}

// ---- The authorization request and its callback -----------------------------------------

export interface AuthorizeInput {
  /** The issued `oaiapp_` client id; absent on the first sign-in. */
  clientId?: string;
  hostId: string;
  redirectUri: string;
  attempt: Attempt;
  idTokenHint?: string;
  loginHint?: string;
}

export function buildAuthorizeUrl(i: AuthorizeInput): string {
  const q = new URLSearchParams();
  q.set('client_id', i.clientId ?? REGISTRATION_CLIENT_ID);
  if (!i.clientId) q.set('agent_name_hint', AGENT_NAME);
  q.set('ext_agent_host_id', i.hostId);
  q.set('response_type', 'code');
  q.set('redirect_uri', i.redirectUri);
  q.set('scope', SCOPES.join(' '));
  q.set('resource', RESOURCE);
  q.set('state', i.attempt.state);
  q.set('nonce', i.attempt.nonce);
  q.set('code_challenge', i.attempt.challenge);
  q.set('code_challenge_method', 'S256');
  if (i.clientId && i.idTokenHint) q.set('id_token_hint', i.idTokenHint);
  if (i.clientId && i.loginHint) q.set('login_hint', i.loginHint);
  return `${AUTHORIZE_URL}?${q}`;
}

/** Whether Chrome's navigation is the redirect back to this attempt's loopback address. */
export function isCallback(url: string | undefined, redirectUri: string): boolean {
  if (!url) return false;
  try {
    const a = new URL(url);
    const b = new URL(redirectUri);
    return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

export interface Callback {
  code: string;
  /** Present on a first sign-in, and may be on a later one. */
  clientId?: string;
  scope?: string;
}

/**
 * Reads the redirect. State is checked before anything else, so a redirect this
 * attempt didn't start never gets as far as the code.
 */
export function parseCallback(url: string, attempt: Pick<Attempt, 'state'>, expectedClientId?: string): Callback {
  const q = new URL(url).searchParams;
  if (q.get('state') !== attempt.state) {
    throw new ChatGptError('state-mismatch', 'The sign-in response did not match this attempt, so it was ignored. Try again.');
  }
  const error = q.get('error');
  if (error === 'access_denied') throw new ChatGptError('cancelled', 'Sign-in was cancelled.');
  if (error) throw new ChatGptError('failed', `OpenAI returned an error: ${error}.`);
  const code = q.get('code');
  if (!code) throw new ChatGptError('failed', 'OpenAI did not send a sign-in code.');
  const clientId = q.get('client_id') ?? undefined;
  if (expectedClientId) {
    if (clientId && clientId !== expectedClientId) throw new ChatGptError('client-mismatch', 'OpenAI answered for a different app registration, so the sign-in was rejected.');
  } else if (!clientId || clientId === REGISTRATION_CLIENT_ID) {
    throw new ChatGptError('no-client-id', 'OpenAI did not issue a client id, so registration is incomplete. Try again.');
  }
  return { code, clientId, scope: q.get('scope') ?? undefined };
}

// ---- Tokens ----------------------------------------------------------------------

export interface TokenSet {
  idToken?: string;
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  /** ms since epoch */
  expiresAt: number;
  scopes: string[];
  savedAt: number;
}

type Fetch = typeof fetch;

async function postForm(f: Fetch, url: string, body: Record<string, string>, init: RequestInit = {}): Promise<Response> {
  try {
    return await f(url, {
      ...init,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(body),
    });
  } catch {
    throw new ChatGptError('network', "grammarfree couldn't reach OpenAI to sign in. Check your internet connection.");
  }
}

/** Codes OpenAI documents for a refresh token that will never work again. */
const DEAD_REFRESH = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];

async function tokenResponse(res: Response, now: number, previous?: TokenSet): Promise<TokenSet> {
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !data) {
    const raw = data?.error;
    const code = typeof raw === 'string' ? raw : typeof (raw as any)?.code === 'string' ? (raw as any).code : '';
    if (DEAD_REFRESH.includes(code) || (res.status === 400 && code === '')) {
      throw new ChatGptError('invalid-grant', 'The ChatGPT sign-in is no longer valid. Sign in again.', res.status);
    }
    if (code === 'invalid_client') throw new ChatGptError('failed', 'OpenAI no longer accepts this app registration.', res.status);
    if (res.status >= 500 || res.status === 429) throw new ChatGptError('unavailable', 'OpenAI sign-in is unavailable right now. Try again soon.', res.status);
    throw new ChatGptError('failed', `OpenAI sign-in failed (${res.status}).`, res.status);
  }
  const access = data.access_token;
  if (typeof access !== 'string' || !access) throw new ChatGptError('failed', 'OpenAI answered without an access token.');
  const expires = Number(data.expires_in);
  const scope = typeof data.scope === 'string' ? data.scope : undefined;
  return {
    idToken: typeof data.id_token === 'string' ? data.id_token : previous?.idToken,
    accessToken: access,
    // Refresh tokens rotate; keep the old one only if the reply carries none.
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : previous?.refreshToken,
    tokenType: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
    expiresAt: now + (Number.isFinite(expires) && expires > 0 ? expires : 3600) * 1000,
    scopes: scope ? scope.split(/\s+/).filter(Boolean) : (previous?.scopes ?? []),
    savedAt: now,
  };
}

export async function exchangeCode(
  f: Fetch,
  i: { clientId: string; code: string; verifier: string; redirectUri: string },
  now = Date.now(),
): Promise<TokenSet> {
  const res = await postForm(f, TOKEN_URL, {
    grant_type: 'authorization_code',
    client_id: i.clientId,
    code: i.code,
    code_verifier: i.verifier,
    redirect_uri: i.redirectUri,
    resource: RESOURCE,
  });
  return tokenResponse(res, now);
}

/** Refreshing keeps the grant's scopes (no `scope` is sent) and rotates the refresh token. */
export async function refreshTokens(f: Fetch, i: { clientId: string; refreshToken: string }, previous: TokenSet, now = Date.now()): Promise<TokenSet> {
  const res = await postForm(f, TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: i.clientId,
    refresh_token: i.refreshToken,
    resource: RESOURCE,
  });
  return tokenResponse(res, now, previous);
}

/** An empty 200 means revoked, including when the token was already dead. Returns whether OpenAI confirmed. */
export async function revokeRefreshToken(f: Fetch, i: { clientId: string; refreshToken: string }): Promise<boolean> {
  try {
    const res = await postForm(f, REVOKE_URL, { token: i.refreshToken, token_type_hint: 'refresh_token', client_id: i.clientId }, { redirect: 'error' });
    return res.ok;
  } catch {
    return false;
  }
}

// ---- ID token ------------------------------------------------------------------------

export interface IdClaims {
  sub: string;
  iss: string;
  email?: string;
  name?: string;
  [k: string]: unknown;
}

const b64urlToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const decodePart = (s: string) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

export interface Jwks {
  keys: (JsonWebKey & { kid?: string })[];
}

export const JWKS_TIMEOUT_MS = 15_000;

/** Fetches OpenAI's signing keys. Kept for the life of the worker, and fetched again when a token names an unknown key. */
export function jwksLoader(f: Fetch): (refresh?: boolean) => Promise<Jwks> {
  let cached: Jwks | undefined;
  return async (refresh = false) => {
    if (cached && !refresh) return cached;
    // The limit covers the body too. Signing out waits for an open sign-in, so this may not stall.
    const keys: Jwks | null = await f(JWKS_URL, { signal: AbortSignal.timeout(JWKS_TIMEOUT_MS) }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    if (!keys) throw new ChatGptError('network', "grammarfree couldn't load OpenAI's signing keys to check the sign-in.");
    return (cached = keys);
  };
}

/**
 * Checks an ID token the way the docs require: RS256 signature against OpenAI's
 * JWKS, issuer, audience (the issued client id), expiry and the attempt's nonce.
 * A refresh may return a token without a nonce; pass `nonce` only for sign-in.
 */
export async function verifyIdToken(
  token: string,
  opts: { clientId: string; nonce?: string; now?: number; jwks: Jwks | ((refresh?: boolean) => Promise<Jwks>); subtle?: SubtleCrypto },
): Promise<IdClaims> {
  const bad = (why: string) => new ChatGptError('invalid-id-token', `OpenAI's sign-in could not be verified (${why}).`);
  const parts = token.split('.');
  if (parts.length !== 3) throw bad('malformed token');
  let header: { alg?: string; kid?: string };
  let claims: IdClaims & { aud?: string | string[]; exp?: number; nonce?: string };
  try {
    header = decodePart(parts[0]!);
    claims = decodePart(parts[1]!);
  } catch {
    throw bad('malformed token');
  }
  if (header.alg !== 'RS256') throw bad('unexpected algorithm');
  const subtle = opts.subtle ?? globalThis.crypto.subtle;
  const load = async (refresh: boolean) => (typeof opts.jwks === 'function' ? opts.jwks(refresh) : opts.jwks);
  let jwk = (await load(false)).keys.find((k) => k.kid === header.kid);
  if (!jwk && typeof opts.jwks === 'function') jwk = (await load(true)).keys.find((k) => k.kid === header.kid);
  if (!jwk) throw bad('unknown signing key');
  const key = await subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]!), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw bad('bad signature');
  if (claims.iss !== ISSUER) throw bad('wrong issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(opts.clientId)) throw bad('wrong audience');
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + 60 < now) throw bad('expired');
  if (opts.nonce !== undefined && claims.nonce !== opts.nonce) throw bad('wrong nonce');
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad('no subject');
  return claims;
}

export const hasPlanScope = (scopes: readonly string[]) => scopes.includes(DIRECT_SCOPE);
