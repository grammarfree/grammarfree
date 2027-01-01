import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JWKS_URL, REVOKE_URL, TOKEN_URL, type Jwks } from '../src/core/chatgpt/oauth';
import { eraseAll, SETTINGS_VERSION, updateSettings } from '../src/core/storage';
import type { Request, Response } from '../src/core/types';
import { json, signer } from './helpers/chatgpt';

/*
  Erasing all data while a ChatGPT sign-in is open. These run the real worker against a
  stand-in for chrome and OpenAI, and erase from the page's side, as Settings does.
*/

type Listener = (req: Request, sender: chrome.runtime.MessageSender, respond: (r: Response<Request>) => void) => boolean;
let onMessage: Listener;
let stored: Record<string, any> = {};
/** False when the worker gets no message from the page that erases. */
let heard = true;
/** False when the worker gets it and never answers. */
let answers = true;
/** What happened, in order. */
let log: string[] = [];
/** Requests to OpenAI held here until released, by address. */
let hold: Record<string, Promise<void>> = {};
/** Refresh tokens OpenAI was asked to revoke, and its answer. */
let revoked: (string | null)[] = [];
let revoking: () => Promise<globalThis.Response>;
/** Runs just before the worker's new ChatGPT record lands in storage. */
let landing: (() => Promise<unknown>) | undefined;
/** The worker's listeners for storage changes. Only the ChatGPT record's are played here. */
const onStored: ((changes: object, area: string) => void)[] = [];
let sign: Awaited<ReturnType<typeof signer>>['sign'];
let jwks: Jwks;
let authorize: URL | undefined;
const ID = 'gf';
/** All that is left after an erase: a mark that says it happened. */
const ERASED = { settings: { version: SETTINGS_VERSION, erased: expect.any(String) } };
const page = { id: ID, url: `chrome-extension://${ID}/options.html` };

const event = () => ({ addListener: () => {} });
const updated = new Set<(id: number, change: { url?: string }, tab: { url?: string }) => void>();
const post = (req: Request) => new Promise<Response<Request>>((ok) => void onMessage(req, page, ok));

const queues = new Map<string, Promise<unknown>>();
const locks = {
  request: (name: string, ...rest: any[]) => {
    const run = (queues.get(name) ?? Promise.resolve()).then(() => rest.at(-1)());
    queues.set(name, run.catch(() => {}));
    return run;
  },
  query: async () => ({ held: [], pending: [] }),
};

/** OpenAI's redirect to the address the sign-in asked for, in its tab. */
function finishSigningIn() {
  const url = `${authorize!.searchParams.get('redirect_uri')}?code=c&state=${authorize!.searchParams.get('state')}&client_id=oaiapp_issued`;
  [...updated].forEach((l) => l(7, { url }, { url }));
}

async function openAi(input: string, init?: RequestInit): Promise<globalThis.Response> {
  const url = String(input);
  // Nothing listens on the callback ports.
  if (url.startsWith('http://127.0.0.1')) throw new TypeError('refused');
  if (url === REVOKE_URL) {
    revoked.push(new URLSearchParams(String(init?.body)).get('token'));
    return revoking();
  }
  const kind = url === TOKEN_URL ? 'token' : url === JWKS_URL ? 'jwks' : 'models';
  log.push(kind);
  init?.signal?.addEventListener('abort', () => log.push(`${kind} aborted`));
  await hold[kind];
  init?.signal?.throwIfAborted();
  if (kind === 'jwks') return json(jwks);
  if (kind === 'models') return json({ data: [] });
  if (new URLSearchParams(String(init?.body)).get('grant_type') === 'refresh_token') return json({ access_token: 'made-up-access-2', refresh_token: 'made-up-refresh-2', expires_in: 3600 });
  const idToken = await sign({ aud: 'oaiapp_issued', sub: 'made-up', email: 'made-up@example.com', nonce: authorize!.searchParams.get('nonce'), exp: Date.now() / 1000 + 600 });
  return json({ access_token: 'made-up-access', refresh_token: 'made-up-refresh', id_token: idToken, expires_in: 3600, scope: 'openid chatgpt.tokens.use.direct' });
}

/** Holds requests of one kind until the returned function is called. */
function holding(kind: string): () => void {
  let release!: () => void;
  hold[kind] = new Promise((ok) => (release = ok));
  return release;
}

beforeAll(async () => {
  ({ sign, jwks } = await signer());
  vi.stubGlobal('__GF_DEV_RELOAD__', false);
  vi.stubGlobal('defineBackground', (main: () => void) => main);
  vi.stubGlobal('navigator', { locks });
  vi.stubGlobal('fetch', openAi);
  vi.stubGlobal('chrome', {
    runtime: {
      id: ID,
      getURL: (path: string) => `chrome-extension://${ID}${path}`,
      onInstalled: event(),
      onStartup: event(),
      onMessage: { addListener: (f: Listener) => { onMessage = f; } },
      sendMessage: async (req: Request) => {
        if (!heard) throw new Error('Could not establish connection. Receiving end does not exist.');
        const answer = post(req);
        return answers ? answer : new Promise(() => {});
      },
    },
    storage: {
      local: {
        get: async (keys: string | string[] | null) =>
          structuredClone(keys === null ? stored : Object.fromEntries([keys].flat().filter((k) => k in stored).map((k) => [k, stored[k]]))),
        set: async (items: object) => {
          if ('chatgpt' in items) await landing?.();
          Object.assign(stored, structuredClone(items));
        },
        remove: async (keys: string | string[]) => [keys].flat().forEach((k) => delete stored[k]),
        clear: async () => {
          log.push('cleared');
          const { chatgpt } = stored;
          stored = {};
          if (chatgpt) onStored.forEach((f) => f({ chatgpt: { oldValue: chatgpt } }, 'local'));
          // Chrome's answer comes a moment after the data is gone.
          await new Promise((ok) => setTimeout(ok, 5));
        },
      },
      session: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener: (f: (typeof onStored)[number]) => void onStored.push(f) },
    },
    tabs: {
      create: async ({ url }: { url: string }) => {
        authorize = new URL(url);
        return { id: 7 };
      },
      remove: async () => void log.push('tab closed'),
      onUpdated: { addListener: (f: never) => updated.add(f), removeListener: (f: never) => updated.delete(f) },
      onRemoved: { addListener: () => {}, removeListener: () => {} },
      onActivated: event(),
    },
    alarms: { onAlarm: event() },
    commands: { onCommand: event() },
  });
  const { default: start } = await import('../entrypoints/background');
  (start as unknown as () => void)();
});

beforeEach(() => {
  [stored, heard, answers, log, hold, authorize, revoked, landing] = [{}, true, true, [], {}, undefined, [], undefined];
  revoking = async () => new Response('');
});

describe('erasing while a ChatGPT sign-in is open', () => {
  it('stops the sign-in before clearing storage, and finishing it stores nothing', async () => {
    const answer = post({ type: 'chatgpt-sign-in' });
    await vi.waitFor(() => expect(authorize).toBeDefined());
    await eraseAll();
    finishSigningIn();
    expect(await answer).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') });
    expect(log).toEqual(['tab closed', 'cleared']);
    expect(stored).toEqual(ERASED);
  });

  it('stops the model lookup before clearing storage, and writes no settings', async () => {
    const release = holding('models');
    const answer = post({ type: 'chatgpt-sign-in' });
    await vi.waitFor(() => expect(authorize).toBeDefined());
    finishSigningIn();
    await vi.waitFor(() => expect(log).toContain('models'));
    await eraseAll();
    release();
    expect(await answer).toMatchObject({ ok: false });
    expect(log.indexOf('models aborted')).toBeGreaterThan(-1);
    expect(log.indexOf('models aborted')).toBeLessThan(log.indexOf('cleared'));
    expect(stored).toEqual(ERASED);
  });

  it('stores nothing when the worker never hears of an erase made while the sign-in waits its turn', async () => {
    heard = false;
    let free!: () => void;
    void locks.request('grammarfree:chatgpt', () => new Promise<void>((ok) => (free = ok)));
    const answer = post({ type: 'chatgpt-sign-in' });
    await new Promise((ok) => setTimeout(ok, 5));
    await eraseAll();
    free();
    // The sign-in would go on from here.
    await Promise.race([answer, vi.waitFor(() => expect(authorize).toBeDefined())]);
    if (authorize) finishSigningIn();
    expect(await answer).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') });
    expect(stored).toEqual(ERASED);
    expect(authorize).toBeUndefined();
  });

  it.each([true, false])('revokes tokens that arrive for a sign-in already cancelled, worker told: %s', async (told) => {
    heard = told;
    const release = holding('token');
    const answer = post({ type: 'chatgpt-sign-in' });
    await vi.waitFor(() => expect(authorize).toBeDefined());
    finishSigningIn();
    await vi.waitFor(() => expect(log).toContain('token'));
    await eraseAll();
    release();
    expect(await answer).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(revoked).toEqual(['made-up-refresh']));
    expect(stored).toEqual(ERASED);
  });

  it.each(['the tab is open', 'the code is exchanged'])('stores nothing when the worker never hears of an erase made while %s', async (when) => {
    heard = false;
    const release = holding('token');
    const answer = post({ type: 'chatgpt-sign-in' });
    await vi.waitFor(() => expect(authorize).toBeDefined());
    if (when === 'the tab is open') {
      await eraseAll();
      finishSigningIn();
    } else {
      finishSigningIn();
      await vi.waitFor(() => expect(log).toContain('token'));
      await eraseAll();
    }
    release();
    expect(await answer).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') });
    expect(stored).toEqual(ERASED);
  });

  it('writes no settings when the worker never hears, and its save is queued behind the erase', async () => {
    heard = false;
    const release = holding('models');
    const answer = post({ type: 'chatgpt-sign-in' });
    await vi.waitFor(() => expect(authorize).toBeDefined());
    finishSigningIn();
    await vi.waitFor(() => expect(log).toContain('models'));
    const asked = vi.spyOn(locks, 'request');
    const waiting = (n: number) => vi.waitFor(() => expect(asked.mock.calls.filter(([name]) => name === 'grammarfree:settings')).toHaveLength(n));
    let free!: () => void;
    void locks.request('grammarfree:settings', () => new Promise<void>((ok) => (free = ok)));
    const erased = eraseAll();
    await waiting(2);
    release();
    await waiting(3);
    asked.mockRestore();
    free();
    await erased;
    const answered = await answer;
    expect(stored).toEqual(ERASED);
    expect(answered).toMatchObject({ ok: true, data: { signedIn: false, planEnabled: false } });
  });

  it('still saves the account when the sign-in finishes, and clears it on signing out', async () => {
    const answer = post({ type: 'chatgpt-sign-in' });
    await vi.waitFor(() => expect(authorize).toBeDefined());
    finishSigningIn();
    expect(await answer).toMatchObject({ ok: true, data: { signedIn: true, email: 'made-up@example.com', planEnabled: true } });
    expect(stored.settings.provider).toMatchObject({ kind: 'chatgpt', account: 'made-up@example.com' });
    await post({ type: 'chatgpt-sign-out' });
    expect(stored.settings.provider.kind).toBe('chatgpt');
    expect(JSON.stringify(stored)).not.toContain('made-up@');
    expect(stored.chatgpt.tokens).toBeUndefined();
  });

  it('erases everything even when the worker never answers', async () => {
    answers = false;
    stored = { settings: { dialect: 'british' }, chatgpt: { hostId: 'made-up' } };
    const late = new Promise((ok) => setTimeout(ok, 200, 'still waiting'));
    expect(await Promise.race([eraseAll(), late])).toBeUndefined();
    expect(stored).toEqual(ERASED);
  });
});

describe('erasing while signed in with ChatGPT', () => {
  const signedIn = (expiresAt = Date.now() + 3_600_000) => ({
    settings: { provider: { kind: 'chatgpt', account: 'made-up@example.com' } },
    chatgpt: {
      hostId: 'urn:uuid:11111111-1111-4111-8111-111111111111',
      account: { clientId: 'oaiapp_issued', subject: 'made-up', email: 'made-up@example.com' },
      tokens: { accessToken: 'made-up-access', refreshToken: 'made-up-refresh', tokenType: 'Bearer', expiresAt, scopes: ['openid', 'chatgpt.tokens.use.direct'], savedAt: 1 },
    },
  });
  /** Makes the worker renew an expired sign-in. */
  const renew = () => post({ type: 'models', provider: { kind: 'chatgpt', account: 'made-up@example.com' } });
  const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms, 'still waiting'));

  it('revokes the sign-in at OpenAI, without storing it again', async () => {
    stored = signedIn();
    await eraseAll();
    await vi.waitFor(() => expect(revoked).toEqual(['made-up-refresh']));
    await pause(5);
    expect(stored).toEqual(ERASED);
  });

  it.each([
    ['cannot be reached', async () => { throw new TypeError('offline'); }],
    ['refuses', async () => new Response('', { status: 500 })],
    ['never answers', () => new Promise<globalThis.Response>(() => {})],
  ])('erases at once when OpenAI %s', async (_, answer) => {
    revoking = answer;
    stored = signedIn();
    expect(await Promise.race([eraseAll(), pause(200)])).toBeUndefined();
    expect(stored).toEqual(ERASED);
    await vi.waitFor(() => expect(revoked.length).toBeGreaterThan(0));
    await pause(5);
    expect(stored).toEqual(ERASED);
  });

  it('signs out of Settings without waiting for OpenAI, whose late answer then changes nothing', async () => {
    stored = signedIn();
    let reply!: (r: globalThis.Response) => void;
    revoking = () => new Promise((ok) => (reply = ok));
    const out = post({ type: 'chatgpt-sign-out' });
    await vi.waitFor(() => expect(revoked).toEqual(['made-up-refresh']));
    await vi.waitFor(() => expect(stored.settings.provider.account).toBeUndefined());
    // Signed in again before OpenAI answers.
    await updateSettings({ provider: { kind: 'chatgpt', account: 'made-up-2@example.com' } });
    reply(new Response(''));
    expect(await out).toMatchObject({ ok: true, data: { revoked: true } });
    expect(stored.settings.provider.account).toBe('made-up-2@example.com');
  });

  it('asks OpenAI nothing when there was no sign-in, or it was signed out', async () => {
    const { settings, chatgpt: { tokens: _, ...left } } = signedIn();
    for (const was of [{ settings }, { settings, chatgpt: left }]) {
      stored = was;
      await eraseAll();
      await pause(5);
    }
    expect(revoked).toEqual([]);
  });

  it('does not wait for a renewal under way, which then stores nothing and is revoked too', async () => {
    stored = signedIn(0);
    const release = holding('token');
    const answer = renew();
    await vi.waitFor(() => expect(log).toContain('token'));
    expect(await Promise.race([eraseAll(), pause(200)])).toBeUndefined();
    expect(stored).toEqual(ERASED);
    release();
    expect(await answer).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(revoked).toEqual(['made-up-refresh', 'made-up-refresh-2']));
    expect(stored).toEqual(ERASED);
  });

  it('leaves no token and no email when a renewal and a settings save land inside the erase', async () => {
    stored = signedIn(0);
    let erased: Promise<void> | undefined;
    let saved: Promise<unknown> | undefined;
    // The renewal has read the record and is about to write it: erase now, and let it land only after the clearing if it can.
    landing = async () => {
      landing = undefined;
      erased = eraseAll();
      saved = updateSettings({ provider: { kind: 'chatgpt', account: 'made-up@example.com' } }, 'chatgpt');
      for (let i = 0; i < 20 && !log.includes('cleared'); i++) await pause(1);
    };
    await renew();
    await Promise.all([erased, saved]);
    await pause(5);
    expect(log).toContain('cleared');
    expect(stored).toEqual(ERASED);
  });

  it('stores nothing when a sign-in makes its host id after the clearing', async () => {
    let free!: () => void;
    void locks.request('grammarfree:chatgpt', () => new Promise<void>((ok) => (free = ok)));
    const answer = post({ type: 'chatgpt-sign-in' });
    await pause(5);
    const erased = eraseAll();
    await vi.waitFor(() => expect(log).toContain('cleared'));
    free();
    await erased;
    expect(await answer).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') });
    expect(stored).toEqual(ERASED);
  });
});
