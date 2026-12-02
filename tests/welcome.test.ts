import { describe, expect, it } from 'vitest';
import { __setWasmUrl, lintLocal } from '../src/core/local';
import { DEFAULT_SETTINGS } from '../src/core/storage';
import type { Settings } from '../src/core/types';
import {
  clearGeminiKey,
  detectChromeAi,
  downloadChromeAi,
  geminiKey,
  plainError,
  PRACTICE,
  practiceProgress,
  STEPS,
  switchProvider,
} from '../entrypoints/welcome/setup';

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over });

describe('switchProvider', () => {
  it('keeps the provider in use for later and starts from the saved setup', () => {
    const anthropic = { kind: 'anthropic' as const, apiKey: 'sk-a', model: 'claude' };
    const saved = { kind: 'gemini' as const, baseUrl: 'https://proxy.example', model: 'gemini-x', apiKey: 'old' };
    const patch = switchProvider(settings({ provider: anthropic, savedProviders: { gemini: saved } }), 'gemini', { apiKey: 'new' });
    expect(patch.provider).toEqual({ ...saved, apiKey: 'new' });
    expect(patch.savedProviders).toEqual({ anthropic, gemini: { ...saved, apiKey: 'new' } });
  });

  it('starts from the defaults for a provider never set up', () => {
    const patch = switchProvider(settings(), 'chrome-ai');
    expect(patch.provider).toEqual({ kind: 'chrome-ai', baseUrl: undefined, model: undefined });
    expect(patch.savedProviders?.gemini).toEqual(DEFAULT_SETTINGS.provider);
  });

  it('changes the provider in use in place', () => {
    const patch = switchProvider(settings(), 'gemini', { apiKey: 'k' });
    expect(patch.provider).toEqual({ ...DEFAULT_SETTINGS.provider, apiKey: 'k' });
  });
});

describe('Gemini key', () => {
  it('reads the key whether or not Gemini is in use', () => {
    expect(geminiKey(settings())).toBe('');
    expect(geminiKey(settings({ provider: { ...DEFAULT_SETTINGS.provider, apiKey: 'k1' } }))).toBe('k1');
    expect(geminiKey(settings({ provider: { kind: 'ollama' }, savedProviders: { gemini: { kind: 'gemini', apiKey: 'k2' } } }))).toBe('k2');
  });

  it('clears the key without switching provider', () => {
    const ollama = { kind: 'ollama' as const, baseUrl: 'http://localhost:11434' };
    const patch = clearGeminiKey(settings({ provider: ollama, savedProviders: { gemini: { kind: 'gemini', apiKey: 'k' } } }));
    expect(patch.provider).toBeUndefined();
    expect(patch.savedProviders?.gemini?.apiKey).toBe('');
    expect(clearGeminiKey(settings({ provider: ollama }))).toEqual({});
    expect(clearGeminiKey(settings({ provider: { ...DEFAULT_SETTINGS.provider, apiKey: 'k' } })).provider?.apiKey).toBe('');
  });
});

describe('plainError', () => {
  it('explains a key Google turned down', () => {
    const body = '400 Bad Request: {"error": {"code": 400, "message": "API key not valid. Please pass a valid API key.", "status": "INVALID_ARGUMENT"}}';
    expect(plainError('gemini', body)).toEqual({ message: "Google didn't accept this key.", hint: 'Copy the whole key from Google AI Studio and paste it again.' });
    expect(plainError('anthropic', 'The provider rejected the API key. Check it in grammarfree settings.').message).toBe("Anthropic didn't accept the key.");
  });

  it('explains a network failure', () => {
    expect(plainError('gemini', 'TypeError: Failed to fetch').message).toBe("grammarfree couldn't reach Google Gemini.");
  });

  it('pulls the readable message out of a JSON error', () => {
    const body = '500 Internal Server Error: {"error": {"code": 500, "message": "The model is \\"overloaded\\".", "status": "UNAVAILABLE"}}';
    expect(plainError('gemini', body).message).toBe('Google Gemini returned an error: The model is "overloaded".');
  });

  it('passes other messages through', () => {
    const msg = 'Rate limit reached. Checking resumes in about 30 seconds.';
    expect(plainError('gemini', msg)).toEqual({ message: msg });
  });
});

describe('detectChromeAi', () => {
  const scope = (availability: () => Promise<unknown>) => ({ LanguageModel: { availability } });

  it('reports what Chrome says', async () => {
    expect(await detectChromeAi(scope(async () => 'available'))).toBe('available');
    expect(await detectChromeAi(scope(async () => 'downloadable'))).toBe('downloadable');
    expect(await detectChromeAi(scope(async () => 'downloading'))).toBe('downloading');
  });

  it('treats anything unconfirmed as unavailable', async () => {
    expect(await detectChromeAi({})).toBe('unavailable');
    expect(await detectChromeAi(scope(async () => 'readily'))).toBe('unavailable');
    expect(await detectChromeAi(scope(async () => { throw new Error('no'); }))).toBe('unavailable');
    expect(await detectChromeAi(scope(() => new Promise(() => {})), 10)).toBe('unavailable');
  });

  it('reports download progress and closes the session', async () => {
    const seen: number[] = [];
    let destroyed = false;
    const LanguageModel = {
      async create(opts: { monitor(m: EventTarget): void }) {
        const m = new EventTarget();
        opts.monitor(m);
        for (const loaded of [0, 0.5, 1]) m.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded }));
        return { destroy: () => (destroyed = true) };
      },
    };
    await downloadChromeAi((f) => seen.push(f), { LanguageModel });
    expect(seen).toEqual([0, 0.5, 1]);
    expect(destroyed).toBe(true);
  });
});

describe('the practice note', () => {
  const rel = '../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm';
  __setWasmUrl(new URL(rel, import.meta.url).href);

  it('has mistakes the local checks mark', async () => {
    const out = await lintLocal(PRACTICE, { dialect: 'american', dictionary: [] });
    const flagged = out.map((s) => s.original);
    for (const word of ['definately', 'their', 'the the', 'some where']) expect(flagged).toContain(word);
  }, 60000);
});

describe('practice progress', () => {
  it('starts with every planted slip still to fix', () => {
    expect(practiceProgress(PRACTICE).map((f) => [f.id, f.done])).toEqual([
      ['spelling', false],
      ['grammar', false],
      ['repeat', false],
      ['split', false],
    ]);
  });

  it('ticks off each slip once it is gone, whatever the case', () => {
    const fixed = PRACTICE.replace('definately', 'definitely').replace('the the', 'the');
    expect(practiceProgress(fixed).filter((f) => f.done).map((f) => f.id)).toEqual(['spelling', 'repeat']);
    expect(practiceProgress(PRACTICE.toUpperCase()).every((f) => !f.done)).toBe(true);
  });

  it('counts a note with all four fixed as clean', () => {
    const clean = PRACTICE.replace('definately', 'definitely').replace('their is', 'there is').replace('the the', 'the').replace('some where', 'somewhere');
    expect(practiceProgress(clean).every((f) => f.done)).toBe(true);
  });
});

describe('the guide', () => {
  it('opens on the welcome screen, which holds the practice note', () => {
    expect(STEPS[0]).toBe('hello');
    expect(STEPS).not.toContain('practice');
  });
});
