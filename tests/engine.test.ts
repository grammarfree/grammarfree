import { describe, expect, it, vi } from 'vitest';
import { Engine, RateLimiter, paragraphs } from '../src/core/engine';
import { DEFAULT_SETTINGS } from '../src/core/storage';
import type { Provider } from '../src/core/types';

describe('paragraphs', () => {
  it('keeps offsets and skips blank lines', () => {
    expect(paragraphs('Hello there.\n\nSecond line')).toEqual([
      { id: 0, offset: 0, text: 'Hello there.' },
      { id: 1, offset: 14, text: 'Second line' },
    ]);
  });
});

describe('Engine.check', () => {
  const reply = (paras: string) => {
    // Echo a fix for every "teh" found in the request.
    const items = [...paras.matchAll(/<p id="(\d+)">([^<]*)<\/p>/g)]
      .filter((m) => m[2]!.includes('teh'))
      .map((m) => ({ p: Number(m[1]), original: 'teh', replacements: ['the'], title: 'Fix spelling', explanation: '', category: 'correctness' }));
    return JSON.stringify({ suggestions: items });
  };

  it('only sends changed paragraphs and maps offsets into the full text', async () => {
    const complete = vi.fn(async (_s: string, u: string) => reply(u));
    const engine = new Engine(() => ({ complete }) as Provider);
    const s = { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' as const } };

    const first = await engine.check('I saw teh cat.\nAll good here.', s);
    expect(first.map((x) => [x.start, x.end])).toEqual([[6, 9]]);
    expect(complete).toHaveBeenCalledTimes(1);

    const second = await engine.check('I saw teh cat.\nAll good here.\nAnd teh dog.', s);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1]![1]).not.toContain('I saw');
    expect(second.map((x) => x.start)).toEqual([6, 34]);
  });

  it('re-checks only the paragraphs that contain a changed dictionary word', async () => {
    // Like a real model, this one follows the dictionary in its instructions.
    const complete = vi.fn(async (sys: string, u: string) => (/misspelled: .*teh/.test(sys) ? '{"suggestions":[]}' : reply(u)));
    const engine = new Engine(() => ({ complete }) as Provider);
    const s = { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' as const } };
    const text = 'I saw teh cat.\nAll good here.';

    expect(await engine.check(text, { ...s, dictionary: ['teh'] })).toEqual([]);
    await engine.check(text, { ...s, dictionary: ['teh', 'zebra'] });
    expect(complete).toHaveBeenCalledTimes(1);

    expect((await engine.check(text, s)).map((x) => x.original)).toEqual(['teh']);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1]![1]).not.toContain('All good');
  });

  it('counts only text actually sent, and sends again when asked for a fresh check', async () => {
    const complete = vi.fn(async (_s: string, u: string) => reply(u));
    const engine = new Engine(() => ({ complete }) as Provider);
    const sent = vi.fn();
    engine.onCheckSent = sent;
    const s = { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' as const } };

    await Promise.all([engine.check('I saw teh cat.', s), engine.check('I saw teh cat.', s)]);
    await engine.check('I saw teh cat.', s);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledTimes(1);

    expect(await engine.check('I saw teh cat.', s, s.goals, { fresh: true })).toHaveLength(1);
    expect(complete).toHaveBeenCalledTimes(2);

    complete.mockRejectedValueOnce(new Error('offline'));
    await expect(engine.check('A new line here.', s)).rejects.toThrow('offline');
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('sends nothing to an address the user has not allowed', async () => {
    vi.stubGlobal('chrome', { permissions: { contains: async () => false } });
    const complete = vi.fn(async () => '{"suggestions":[]}');
    const engine = new Engine(() => ({ complete }) as Provider);
    const s = { ...DEFAULT_SETTINGS, provider: { kind: 'openai-compatible' as const, baseUrl: 'https://api.ex', apiKey: 'k' } };
    await expect(engine.check('I saw teh cat.', s)).rejects.toThrow(/isn't allowed to reach api.ex/);
    expect(complete).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('keeps results for a text with more paragraphs than the cache holds', async () => {
    const complete = vi.fn(async (_s: string, u: string) => reply(u));
    const engine = new Engine(() => ({ complete }) as Provider, 2);
    const s = { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' as const } };
    const text = ['One teh.', 'Two teh.', 'Three teh.', 'Two teh.'].join('\n');

    const out = await engine.check(text, s);
    expect(out.map((x) => text.slice(x.start, x.end))).toEqual(['teh', 'teh', 'teh', 'teh']);
    expect(complete).toHaveBeenCalledTimes(1);
    // The repeated paragraph is sent once.
    expect(complete.mock.calls[0]![1].match(/Two teh/g)).toHaveLength(1);
  });

  it('automatically fails over to configured backup providers when primary fails', async () => {
    const called: string[] = [];
    const engine = new Engine((cfg) => ({
      complete: async (_s: string, u: string) => {
        called.push(cfg.provider.kind);
        if (cfg.provider.kind === 'gemini') throw new Error('429 rate limited');
        return reply(u);
      },
    }) as Provider);
    const s = {
      ...DEFAULT_SETTINGS,
      provider: { kind: 'gemini' as const, apiKey: 'k1' },
      fallbackProviders: ['anthropic' as const, 'ollama' as const],
      savedProviders: {
        gemini: { kind: 'gemini' as const, apiKey: 'k1' },
        anthropic: { kind: 'anthropic' as const, apiKey: 'k2' },
      },
    };

    const out = await engine.check('I saw teh cat.', s);
    expect(out.map((x) => x.original)).toEqual(['teh']);
    expect(called).toEqual(['gemini', 'anthropic']);
  });

  it('does not fail over during a fresh connection test', async () => {
    const called: string[] = [];
    const engine = new Engine((cfg) => ({
      complete: async (_s: string, u: string) => {
        called.push(cfg.provider.kind);
        if (cfg.provider.kind === 'gemini') throw new Error('Invalid key');
        return reply(u);
      },
    }) as Provider);
    const s = {
      ...DEFAULT_SETTINGS,
      provider: { kind: 'gemini' as const, apiKey: 'bad' },
      fallbackProviders: ['anthropic' as const],
      savedProviders: {
        gemini: { kind: 'gemini' as const, apiKey: 'bad' },
        anthropic: { kind: 'anthropic' as const, apiKey: 'k2' },
      },
    };

    await expect(engine.check('I saw teh cat.', s, s.goals, { fresh: true })).rejects.toThrow('Invalid key');
    expect(called).toEqual(['gemini']);
  });
});

describe('RateLimiter', () => {
  it('waits once the per-minute budget is spent and after a 429 pause', () => {
    let t = 0;
    const rl = new RateLimiter(2, () => t);
    rl.take(); rl.take();
    expect(rl.delay()).toBe(60_000);
    t = 30_000;
    expect(rl.delay()).toBe(30_000);
    t = 61_000;
    expect(rl.delay()).toBe(0);
    rl.pause(10);
    expect(rl.delay()).toBe(10_000);
  });
});

describe('provider reply and cache boundaries', () => {
  const settings = { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' as const } };

  it('rejects malformed checks and retries the same paragraph', async () => {
    const complete = vi.fn().mockResolvedValueOnce('maybe').mockResolvedValueOnce('{"suggestions": 0}').mockResolvedValue('{"suggestions":[]}');
    const engine = new Engine(() => ({ complete }));
    await expect(engine.check('some text', settings, settings.goals, { fresh: true })).rejects.toThrow(/invalid suggestions/);
    await expect(engine.check('some text', settings)).rejects.toThrow(/invalid suggestions/);
    expect(await engine.check('some text', settings)).toEqual([]);
    await engine.check('some text', settings);
    expect(complete).toHaveBeenCalledTimes(3);
  });

  it('rejects malformed synonym and tone lists', async () => {
    const engine = new Engine(() => ({ complete: async () => '{"tones":{},"synonyms":"word"}' }));
    await expect(engine.synonyms('word', 'A word.', settings)).rejects.toThrow('invalid synonyms');
    await expect(engine.tone('text', settings)).rejects.toThrow('invalid tones');
  });

  it('keeps a late result on its original connection', async () => {
    let release!: (reply: string) => void;
    const complete = vi.fn().mockImplementationOnce(() => new Promise(resolve => { release = resolve; })).mockResolvedValue('[]');
    const engine = new Engine(() => ({ complete }));
    const first = engine.check('bad word', settings);
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const next = { ...settings, provider: { ...settings.provider, baseUrl: 'http://localhost:2345', account: 'second' } };
    expect(await engine.check('bad word', next)).toEqual([]);
    release('[{"original":"bad","replacement":"good"}]');
    expect(await first).toHaveLength(1);
    expect(await engine.check('bad word', next)).toEqual([]);
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('splits a long line without splitting a surrogate pair or losing offsets', () => {
    const line = 'a'.repeat(7999) + '😀' + 'b'.repeat(8100);
    const chunks = paragraphs('\n' + line);
    expect(chunks.map(p => p.text).join('')).toBe(line);
    for (const p of chunks) {
      expect(p.text.length).toBeLessThanOrEqual(8000);
      expect(line.slice(p.offset - 1, p.offset - 1 + p.text.length)).toBe(p.text);
      expect(p.text.isWellFormed()).toBe(true);
    }
  });
});

it('keeps a 429 on its connection even across model changes', async () => {
  const { ProviderError } = await import('../src/core/providers');
  const complete = vi.fn().mockRejectedValueOnce(new ProviderError('slow down', 429, 40)).mockResolvedValue('[]');
  const engine = new Engine(() => ({ complete }));
  const s = { ...DEFAULT_SETTINGS, provider: { kind: 'ollama' as const, baseUrl: 'http://localhost:1111' } };
  await expect(engine.check('some text', s)).rejects.toMatchObject({ code: 'rate-limit' });
  await engine.check('some text', { ...s, provider: { ...s.provider, baseUrl: 'http://localhost:2222' } });
  await expect(engine.check('another line', { ...s, provider: { ...s.provider, model: 'next' } })).rejects.toMatchObject({ status: 429 });
  expect(complete).toHaveBeenCalledTimes(2);
});

it('admits only fourteen Gemini requests when concurrent waiters wake together', async () => {
  const { ProviderError } = await import('../src/core/providers');
  vi.useFakeTimers();
  try {
    const complete = vi.fn().mockRejectedValueOnce(new ProviderError('wait', 429, 1)).mockResolvedValue('ok');
    const engine = new Engine(() => ({ complete }));
    const s = { ...DEFAULT_SETTINGS, provider: { kind: 'gemini' as const } };
    await expect(engine.compose('first', s)).rejects.toThrow('wait');
    const results = Promise.allSettled(Array.from({ length: 16 }, () => engine.compose('request', s)));
    await vi.advanceTimersByTimeAsync(1000);
    const settled = await results;
    expect(settled.filter(r => r.status === 'fulfilled')).toHaveLength(13);
    expect(complete).toHaveBeenCalledTimes(14);
  } finally {
    vi.useRealTimers();
  }
});
