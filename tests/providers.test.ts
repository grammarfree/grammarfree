import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProvider, mayContact } from '../src/core/providers';
import type { ProviderKind } from '../src/core/types';

const mockFetch = (body: unknown, ok = true) => {
  const f = vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 500, statusText: 'x', json: async () => body, text: async () => ok ? JSON.stringify(body) : 'bad key' });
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
    expect(f.mock.calls[0]![0]).toBe('https://g/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse');
    expect(JSON.parse(f.mock.calls[0]![1].body).generationConfig).toEqual({});
    await createProvider({ kind: 'gemini', baseUrl: 'https://g', apiKey: 'k', model: 'gemini-2.5-flash' }).complete('s', 'u');
    expect(JSON.parse(f.mock.calls[1]![1].body).generationConfig.temperature).toBe(0.2);
  });

  it('gemini reads candidate parts', async () => {
    mockFetch({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    expect(await createProvider({ kind: 'gemini', baseUrl: 'https://g', apiKey: 'k', model: 'm' }).complete('s', 'u')).toBe('ok');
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
    await openai('gpt-5-mini').complete('s', 'u', { schema });
    await openai('openai/gpt-6.1').complete('s', 'u');
    await openai('llama-4').complete('s', 'u');
    const [strict, routed, other] = bodies(f);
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

describe('streamed replies', () => {
  const sse = (...parts: unknown[]) => parts.map((p) => `data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`).join('');
  const lines = (...parts: unknown[]) => parts.map((p) => JSON.stringify(p) + '\n').join('');
  const openai = (content: string, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta: { content }, finish_reason }] });
  const claude = (text: string) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
  const google = (text: string, finishReason?: string) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
  const ollama = (content: string, done: object = { done: false }) => ({ message: { role: 'assistant', content }, ...done });
  const start = { type: 'message_start', message: { content: [], stop_reason: null } };
  const end = (stop_reason: string) => ({ type: 'message_delta', delta: { stop_reason } });

  let n = 0;
  const ask = (kind: ProviderKind, body: string) => {
    const f = vi.fn(async (_url: string, _init: { body: string }) => new Response(body));
    vi.stubGlobal('fetch', f);
    return { f, reply: createProvider({ kind, baseUrl: 'https://x', apiKey: 'k', model: `stream-${n++}` }).complete('s', 'u') };
  };

  it.each<[ProviderKind, string]>([
    ['openai-compatible', ': waiting\n\n' + sse(openai('Hé'), openai('llo'), openai('', 'stop'), { choices: [], usage: {} }, '[DONE]')],
    ['lmstudio', sse(openai('Hé'), openai('llo'), '[DONE]').replaceAll('\n', '\r\n')],
    ['anthropic', 'event: message_start\n' + sse(start, { type: 'ping' }, { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } }, claude('Hé'), claude('llo'), end('end_turn'), { type: 'message_stop' })],
    ['gemini', sse(google('Hé'), google('llo', 'STOP'))],
    ['gemini', JSON.stringify([google('Hé'), google('llo', 'STOP')])],
    ['ollama', lines(ollama('Hé'), ollama('llo'), ollama('', { done: true, done_reason: 'stop' }))],
  ])('%s: asks for a stream and joins it', async (kind, body) => {
    const { f, reply } = ask(kind, body);
    expect(await reply).toBe('Héllo');
    if (kind !== 'gemini') expect(JSON.parse(f.mock.calls[0]![1].body).stream).toBe(true);
  });

  it.each<[string, ProviderKind, string, RegExp]>([
    ['OpenAI ends early', 'openai-compatible', sse(openai('half')), /ended early/],
    ['OpenAI is cut inside a part', 'openai-compatible', sse(openai('half')) + 'data: {"choi', /cut off/],
    ['OpenAI runs out of room', 'openai-compatible', sse(openai('half'), openai('', 'length'), '[DONE]'), /ran out of room/],
    ['OpenAI refuses', 'openai-compatible', sse({ choices: [{ delta: { refusal: 'No' } }] }, openai('', 'stop'), '[DONE]'), /declined/],
    ['Claude ends early', 'anthropic', sse(start, claude('half')), /ended early/],
    ['Claude fails', 'anthropic', sse(start, claude('half'), { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }), /Overloaded/],
    ['Gemini ends early', 'gemini', sse(google('half')), /ended early/],
    ['Gemini runs out of room', 'gemini', sse(google('half', 'MAX_TOKENS')), /ran out of room/],
    ['Gemini blocks its reply', 'gemini', sse(google('half', 'SAFETY')), /declined/],
    ['Gemini blocks the text', 'gemini', sse({ promptFeedback: { blockReason: 'SAFETY' } }), /declined/],
    ['Gemini stops for another reason', 'gemini', sse(google('half', 'OTHER')), /unusable/],
    ['Ollama ends after one line', 'ollama', lines(ollama('half')), /ended early/],
    ['Ollama ends early', 'ollama', lines(ollama('ha'), ollama('lf')), /ended early/],
    ['Ollama runs out of room', 'ollama', lines(ollama('half'), ollama('', { done: true, done_reason: 'length' })), /ran out of room/],
    ['Ollama fails', 'ollama', lines(ollama('half'), { error: 'model crashed' }), /model crashed/],
    ['the reply is empty', 'openai-compatible', '', /ended early/],
  ])('never uses half a reply: %s', async (_name, kind, body, problem) => {
    await expect(ask(kind, body).reply).rejects.toThrow(problem);
  });

  it('pauses for a rate limit that arrives inside the stream', async () => {
    await expect(ask('anthropic', sse(start, { type: 'error', error: { type: 'rate_limit_error', message: 'Slow down' } })).reply)
      .rejects.toMatchObject({ status: 429, code: 'rate-limit', retryAfterSec: 30 });
  });

  it('asks without streaming, keeping the schema, when only streaming is refused', async () => {
    const f = vi.fn(async (_url: string, init: { body: string }) => JSON.parse(init.body).stream
      ? new Response('{"error":{"message":"Your organization must be verified to stream this model.","param":"stream"}}', { status: 400 })
      : new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'hi' } }] })));
    vi.stubGlobal('fetch', f);
    const p = createProvider({ kind: 'openai-compatible', baseUrl: 'https://x', apiKey: 'k', model: 'unverified' });
    for (let i = 0; i < 2; i++) expect(await p.complete('s', 'u', { schema: {} })).toBe('hi');
    expect(f).toHaveBeenCalledTimes(3);
    for (const [, init] of f.mock.calls) expect(JSON.parse(init.body)).toHaveProperty('response_format');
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
