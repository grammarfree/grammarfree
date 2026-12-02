import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProvider, mayContact } from '../src/core/providers';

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
