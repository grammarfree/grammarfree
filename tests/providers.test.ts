import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProvider, mayContact, PROVIDERS } from '../src/core/providers';
import { clearClosableRule } from '../src/core/providers/transport';

const mockFetch = (body: unknown, ok = true) => {
  const f = vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 500, statusText: 'x', json: async () => body, text: async () => 'bad key' });
  vi.stubGlobal('fetch', f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

describe('providers', () => {
  it('openai-compatible sends bearer auth and reads choices', async () => {
    const f = mockFetch({ choices: [{ message: { content: 'hi' } }] });
    const out = await createProvider({ kind: 'openai-compatible', baseUrl: 'https://x/v1/', apiKey: 'k', model: 'm' }).complete('s', 'u');
    expect(out).toBe('hi');
    expect(f.mock.calls[0]![0]).toBe('https://x/v1/chat/completions');
    expect(f.mock.calls[0]![1].headers.authorization).toBe('Bearer k');
  });

  it('ollama reads message.content', async () => {
    mockFetch({ message: { content: '[]' } });
    expect(await createProvider({ kind: 'ollama', baseUrl: 'http://localhost:11434', model: 'm' }).complete('s', 'u')).toBe('[]');
  });

  it('anthropic joins text blocks and sends key header', async () => {
    const f = mockFetch({ content: [{ text: 'a' }, { text: 'b' }] });
    expect(await createProvider({ kind: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', model: 'm' }).complete('s', 'u')).toBe('ab');
    expect(f.mock.calls[0]![1].headers['x-api-key']).toBe('k');
  });

  it('gemini sends no temperature to 3.x models, which ignore it', async () => {
    const f = mockFetch({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await createProvider({ kind: 'gemini', baseUrl: 'https://g', apiKey: 'k', model: 'gemini-3.5-flash-lite' }).complete('s', 'u');
    expect(f.mock.calls[0]![0]).toBe('https://g/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(JSON.parse(f.mock.calls[0]![1].body).generationConfig).toEqual({});
    await createProvider({ kind: 'gemini', baseUrl: 'https://g', apiKey: 'k', model: 'gemini-2.5-flash' }).complete('s', 'u');
    expect(JSON.parse(f.mock.calls[1]![1].body).generationConfig.temperature).toBe(0.2);
  });

  it('gemini reads candidate parts', async () => {
    mockFetch({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    expect(await createProvider({ kind: 'gemini', baseUrl: 'https://g', apiKey: 'k', model: 'm' }).complete('s', 'u')).toBe('ok');
  });

  it('gemini refuses a reply that was cut off or blocked, and passes a whole one', async () => {
    const ask = (body: unknown) => {
      mockFetch(body);
      return createProvider({ kind: 'gemini', baseUrl: 'https://g', apiKey: 'k', model: 'm' }).complete('s', 'u');
    };
    const said = (finishReason?: string) => ({ candidates: [{ content: { parts: [{ text: 'half a rewr' }] }, finishReason }] });
    expect(await ask(said('STOP'))).toBe('half a rewr');
    expect(await ask(said())).toBe('half a rewr');
    await expect(ask(said('MAX_TOKENS'))).rejects.toThrow('Google Gemini ran out of room');
    await expect(ask(said('SAFETY'))).rejects.toThrow('Google Gemini declined');
    await expect(ask(said('OTHER'))).rejects.toThrow('Google Gemini sent an unusable reply');
    await expect(ask({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } })).rejects.toThrow('Google Gemini declined');
  });

  it('ollama refuses a reply that was cut off, and passes a whole one', async () => {
    const ask = (done_reason?: string) => {
      mockFetch({ message: { content: 'half a rewr' }, done: true, done_reason });
      return createProvider({ kind: 'ollama', baseUrl: 'http://localhost:11434', model: 'm' }).complete('s', 'u');
    };
    expect(await ask('stop')).toBe('half a rewr');
    expect(await ask()).toBe('half a rewr');
    await expect(ask('length')).rejects.toThrow('Ollama ran out of room');
  });

  it('surfaces HTTP errors', async () => {
    mockFetch({}, false);
    await expect(createProvider({ kind: 'openai-compatible', baseUrl: 'https://x', model: 'm' }).complete('s', 'u')).rejects.toThrow(/500/);
  });

  it('names the provider when its server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(createProvider({ kind: 'ollama', baseUrl: 'http://localhost:1', model: 'm' }).complete('s', 'u')).rejects.toThrow("grammarfree couldn't reach Ollama.");
    const abort = new DOMException('The operation was aborted.', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
    await expect(createProvider({ kind: 'ollama', baseUrl: 'http://localhost:1', model: 'm' }).complete('s', 'u')).rejects.toBe(abort);
  });

  it('chrome-ai explains when unavailable', async () => {
    await expect(createProvider({ kind: 'chrome-ai' }).complete('s', 'u')).rejects.toThrow(/not available/);
  });
});

describe('mayContact', () => {
  const allowed = (origins: string[]) => {
    const contains = vi.fn(async ({ origins: [o] }: { origins: string[] }) => origins.includes(o!));
    vi.stubGlobal('chrome', { permissions: { contains } });
    return contains;
  };

  it("allows the provider's own host and this computer without asking Chrome", async () => {
    const contains = allowed([]);
    expect(await mayContact({ kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/' })).toBe(true);
    expect(await mayContact({ kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:8080/v1' })).toBe(true);
    expect(contains).not.toHaveBeenCalled();
  });

  it('refuses a half-typed or unallowed host and an invalid address', async () => {
    allowed(['https://openrouter.ai/*']);
    expect(await mayContact({ kind: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1' })).toBe(true);
    expect(await mayContact({ kind: 'openai-compatible', baseUrl: 'https://openrou' })).toBe(false);
    expect(await mayContact({ kind: 'openai-compatible', baseUrl: 'openrouter' })).toBe(false);
  });
});

it('preserves a caller abort after headers arrive', async () => {
  const ctl = new AbortController();
  let ready!: () => void;
  const reading = new Promise<void>(resolve => { ready = resolve; });
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => new Response(new ReadableStream({
    start(stream) {
      init.signal!.addEventListener('abort', () => stream.error(init.signal!.reason));
      ready();
    },
  })));
  const reply = createProvider({ kind: 'ollama' }).complete('system', 'text', { signal: ctl.signal });
  await reading;
  ctl.abort();
  await expect(reply).rejects.toMatchObject({ name: 'AbortError' });
});

it('returns a structured rate limit for a dated Retry-After header', async () => {
  const retry = new Date(Date.now() + 45_000).toUTCString();
  vi.stubGlobal('fetch', async () => new Response('', { status: 429, headers: { 'retry-after': retry } }));
  const error = await createProvider({ kind: 'ollama' }).complete('s', 'u').catch(e => e);
  expect(error).toMatchObject({ status: 429, code: 'rate-limit' });
  expect(error.retryAfterSec).toBeGreaterThanOrEqual(44);
  expect(error.retryAfterSec).toBeLessThanOrEqual(45);
});

describe('reply schema and settings a server may refuse', () => {
  const schema = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false };
  const openai = (model: string) => createProvider({ kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model });
  const claude = (model: string) => createProvider({ kind: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', model });
  const said = (content = 'hi', finish_reason = 'stop') => ({ choices: [{ finish_reason, message: { content } }] });
  const bodies = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map(([, init]) => JSON.parse(init.body));
  /** Refuses the optional settings the way strict servers do. */
  const picky = (reply: unknown, status = 400) => {
    const f = vi.fn(async (_url: string, init: { body: string }) => /response_format|output_config|temperature/.test(init.body)
      ? new Response('unsupported', { status }) : new Response(JSON.stringify(reply)));
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('asks OpenAI-compatible servers for the schema, and sends a temperature only where it is allowed', async () => {
    const f = mockFetch(said());
    const { baseUrl, model } = PROVIDERS['openai-compatible'];
    await createProvider({ kind: 'openai-compatible', baseUrl, model }).complete('s', 'u', { schema });
    await openai('openai/gpt-6.1').complete('s', 'u');
    await openai('llama-4').complete('s', 'u');
    const [strict, routed, other] = bodies(f);
    expect(strict.model).toBe('gpt-6-luna');
    expect(strict.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } });
    expect(strict).not.toHaveProperty('temperature');
    expect(routed).not.toHaveProperty('temperature');
    expect(routed).not.toHaveProperty('response_format');
    expect(other.temperature).toBe(0.2);
  });

  it('asks Claude for the schema and never sends a temperature', async () => {
    const f = mockFetch({ content: [{ text: '{}' }], stop_reason: 'end_turn' });
    await claude('claude-haiku-5-5').complete('s', 'u', { schema });
    const [body] = bodies(f);
    expect(body.output_config).toEqual({ format: { type: 'json_schema', schema } });
    expect(body).not.toHaveProperty('temperature');
  });

  it.each([400, 422])('asks again without them after a %s, with the schema in words, and remembers', async (status) => {
    const f = picky(said(), status);
    const p = openai(`picky-${status}`);
    expect(await p.complete('s', 'u', { schema })).toBe('hi');
    expect(await p.complete('s', 'u', { schema })).toBe('hi');
    expect(f).toHaveBeenCalledTimes(3);
    for (const body of bodies(f).slice(1)) expect(body.messages[0].content).toContain(JSON.stringify(schema));
    await openai(`other-${status}`).complete('s', 'u');
    expect(f).toHaveBeenCalledTimes(5);
  });

  it('falls back for an older Claude model too', async () => {
    const f = picky({ content: [{ text: 'ok' }], stop_reason: 'end_turn' });
    expect(await claude('claude-older').complete('s', 'u', { schema })).toBe('ok');
    expect(bodies(f)[1]).toMatchObject({ max_tokens: 4096 });
  });

  it('does not ask again after other errors, or remember a request that fails either way', async () => {
    const f = vi.fn(async () => new Response('no', { status: 401 }));
    vi.stubGlobal('fetch', f);
    await expect(openai('gated').complete('s', 'u', { schema })).rejects.toMatchObject({ status: 401 });
    expect(f).toHaveBeenCalledTimes(1);
    f.mockImplementation(async () => new Response('too long', { status: 400 }));
    await expect(openai('gated').complete('s', 'u', { schema })).rejects.toMatchObject({ status: 400 });
    expect(f).toHaveBeenCalledTimes(3);
    const back = mockFetch(said());
    await openai('gated').complete('s', 'u', { schema });
    expect(bodies(back)[0]).toHaveProperty('response_format');
  });

  it('refuses a reply that was cut off or declined', async () => {
    mockFetch(said('half a rewr', 'length'));
    await expect(openai('m').complete('s', 'u')).rejects.toThrow(/ran out of room/);
    mockFetch({ choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'No.' } }] });
    await expect(openai('m').complete('s', 'u')).rejects.toThrow(/declined/);
    mockFetch({ content: [{ text: 'half' }], stop_reason: 'max_tokens' });
    await expect(claude('m').complete('s', 'u')).rejects.toThrow(/ran out of room/);
    mockFetch({ content: [], stop_reason: 'refusal' });
    await expect(claude('m').complete('s', 'u')).rejects.toThrow(/declined/);
  });
});

describe('closing cancelled requests (issue #36)', () => {
  const ask = () => createProvider({ kind: 'ollama', baseUrl: 'http://localhost:1', model: 'm' }).complete('s', 'u');
  const answer = () => new Response(JSON.stringify({ message: { content: 'hi' } }));

  /** Chrome's rule and alarm APIs, with what was done to them in order. */
  const browser = (updateSessionRules: (update: { addRules: unknown[] }) => Promise<unknown> = async () => {}) => {
    const log: string[] = [];
    const rules = vi.fn((update: { addRules: unknown[] }) => {
      log.push(update.addRules.length ? 'add' : 'remove');
      return updateSessionRules(update);
    });
    const alarms = {
      create: vi.fn(async (name: string, _info: object) => void log.push(`set ${name}`)),
      clear: vi.fn(async (name: string) => void log.push(`clear ${name}`)),
    };
    vi.stubGlobal('chrome', { runtime: { id: 'own-id' }, declarativeNetRequest: { updateSessionRules: rules }, alarms });
    return { log, rules, alarms };
  };

  it('holds a header rule for its own requests from before the first is sent until the last is over', async () => {
    let on = false;
    const { rules: updateSessionRules } = browser(async ({ addRules }) => { on = addRules.length > 0; });
    const replies: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', vi.fn(() => {
      expect(on).toBe(true);
      return new Promise<Response>((ok) => replies.push(ok));
    }));
    const [first, second] = [ask(), ask()];
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    expect(updateSessionRules.mock.calls[0]![0].addRules).toMatchObject([{ action: { type: 'modifyHeaders' }, condition: { initiatorDomains: ['own-id'] } }]);
    replies[0]!(answer());
    await first;
    expect(on).toBe(true);
    replies[1]!(answer());
    await second;
    expect(on).toBe(false);
  });

  it('sets a 30 second alarm before the rule, and clears it once the rule is gone', async () => {
    const { log, alarms } = browser();
    vi.stubGlobal('fetch', vi.fn(async () => answer()));
    await ask();
    await vi.waitFor(() => expect(log).toEqual(['set closable', 'add', 'remove', 'clear closable']));
    expect(alarms.create).toHaveBeenCalledWith('closable', { periodInMinutes: 0.5 });
  });

  it('keeps the alarm when Chrome fails to remove the rule, so it is tried again', async () => {
    let fails = true;
    const { alarms } = browser(async ({ addRules }) => { if (!addRules.length && fails) throw new Error('no'); });
    vi.stubGlobal('fetch', vi.fn(async () => answer()));
    await ask();
    await clearClosableRule();
    expect(alarms.clear).not.toHaveBeenCalled();
    // The alarm fires.
    fails = false;
    await clearClosableRule();
    expect(alarms.clear).toHaveBeenCalledWith('closable');
  });

  it('keeps the alarm when a later removal fails after an earlier one succeeds', async () => {
    const removals: PromiseWithResolvers<void>[] = [];
    const { alarms } = browser(({ addRules }) => {
      if (addRules.length) return Promise.resolve();
      removals.push(Promise.withResolvers<void>());
      return removals.at(-1)!.promise;
    });
    const [first, second] = [clearClosableRule(), clearClosableRule()];
    removals[0]!.resolve();
    removals[1]!.reject(new Error('no'));
    await Promise.all([first, second]);
    expect(alarms.clear).not.toHaveBeenCalled();
  });

  it('leaves the rule to a running request when the alarm fires', async () => {
    const { log } = browser();
    let reply!: (r: Response) => void;
    const f = vi.fn(() => new Promise<Response>((ok) => (reply = ok)));
    vi.stubGlobal('fetch', f);
    const asked = ask();
    await vi.waitFor(() => expect(f).toHaveBeenCalled());
    await clearClosableRule();
    expect(log).toEqual(['set closable', 'add']);
    reply(answer());
    await asked;
  });

  it('does not clear the alarm of a request that starts while a leftover rule is being removed', async () => {
    let removed!: () => void;
    let slow = true;
    const { log, alarms } = browser(({ addRules }) => !addRules.length && slow ? new Promise<void>((ok) => (removed = ok)) : Promise.resolve());
    let reply!: (r: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((ok) => (reply = ok))));
    // A worker starting after Chrome stopped the last one, then a request.
    const leftover = clearClosableRule();
    const asked = ask();
    removed();
    await leftover;
    await vi.waitFor(() => expect(log).toEqual(['remove', 'set closable', 'add']));
    expect(alarms.clear).not.toHaveBeenCalled();
    slow = false;
    reply(answer());
    await asked;
  });

  it('still asks when Chrome refuses the rule', async () => {
    browser(async () => { throw new Error('no'); });
    vi.stubGlobal('fetch', vi.fn(async () => answer()));
    expect(await ask()).toBe('hi');
  });

  it('still asks when the rule never settles, and takes the rule away after it', async () => {
    vi.useFakeTimers();
    try {
      const { log } = browser(() => new Promise(() => {}));
      const f = vi.fn(async () => answer());
      vi.stubGlobal('fetch', f);
      const reply = ask();
      await vi.advanceTimersByTimeAsync(999);
      expect(f).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await reply).toBe('hi');
      // Chrome applies them in this order, so an add that lands late is still taken away.
      expect(log).toEqual(['set closable', 'add', 'remove']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes the rule away after a cancel the provider ignores', async () => {
    let on = false;
    browser(async ({ addRules }) => { on = addRules.length > 0; });
    const availability = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('LanguageModel', { availability });
    const ctl = new AbortController();
    const reply = createProvider({ kind: 'chrome-ai' }).complete('s', 'u', { signal: ctl.signal });
    await vi.waitFor(() => expect(availability).toHaveBeenCalled());
    expect(on).toBe(true);
    ctl.abort();
    await expect(reply).rejects.toMatchObject({ name: 'AbortError' });
    expect(on).toBe(false);
  });
});

describe('deadline', () => {
  /** Chrome's model hangs and never looks at its signal. */
  const hang = () => vi.stubGlobal('LanguageModel', { availability: () => new Promise(() => {}), create: () => new Promise(() => {}) });

  it('gives up on a provider that never answers, and says which', async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    hang();
    const reply = createProvider({ kind: 'chrome-ai' }).complete('s', 'u');
    expect(timeout).toHaveBeenCalledWith(60_000);
    deadline.abort(new DOMException('signal timed out', 'TimeoutError'));
    await expect(reply).rejects.toThrow(/took too long to answer/);
    timeout.mockRestore();
  });

  it('stops at once when the caller cancels, even if the provider ignores it', async () => {
    hang();
    const ctl = new AbortController();
    const reply = createProvider({ kind: 'chrome-ai' }).complete('s', 'u', { signal: ctl.signal });
    ctl.abort();
    await expect(reply).rejects.toMatchObject({ name: 'AbortError' });
  });
});
