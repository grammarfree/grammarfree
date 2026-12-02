import { base64url, ISSUER, type Jwks } from '../../src/core/chatgpt/oauth';
import type { KV } from '../../src/core/chatgpt/store';

/** A chrome.storage.local stand-in that keeps a copy, like the real one. */
export function memoryKV(initial: Record<string, unknown> = {}): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(initial);
  return {
    data,
    async get(key) {
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
  };
}

const enc = (o: unknown) => base64url(new TextEncoder().encode(JSON.stringify(o)));

/** Signs ID tokens with a throwaway RSA key and exposes the matching JWKS. */
export async function signer(kid = 'test-key') {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwks: Jwks = { keys: [{ ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'RS256', use: 'sig' }] };
  const sign = async (claims: Record<string, unknown>, header: Record<string, unknown> = {}) => {
    const head = enc({ alg: 'RS256', kid, typ: 'JWT', ...header });
    const body = enc({ iss: ISSUER, ...claims });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${base64url(new Uint8Array(sig))}`;
  };
  return { jwks, sign };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export function sse(events: unknown[]): Response {
  const text = events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join('');
  return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
