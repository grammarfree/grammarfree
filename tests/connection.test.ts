import { describe, expect, it } from 'vitest';
import { connState, signature, type LastTest } from '../src/pages/connection';
import { untilLabel } from '../src/pages/pause';
import type { ProviderConfig } from '../src/core/types';

const gemini: ProviderConfig = { kind: 'gemini', apiKey: 'secret-key', model: 'gemini-3.5-flash-lite' };
const passed = (p: ProviderConfig, ok = true): LastTest => ({ sig: signature(p), ok, at: 1 });

describe('connection state', () => {
  it('never puts the key in the signature', () => {
    expect(signature(gemini)).not.toContain('secret-key');
    expect(signature({ ...gemini, apiKey: 'other' })).toBe(signature(gemini));
  });

  it('asks for what is missing before anything else', () => {
    expect(connState({ ...gemini, apiKey: '' }, passed(gemini))).toBe('needs-key');
    expect(connState({ kind: 'ollama', baseUrl: ' ' }, null)).toBe('needs-address');
    expect(connState({ kind: 'chrome-ai' }, null)).toBe('untested');
  });

  it('shows the last test only while it still applies', () => {
    expect(connState(gemini, null)).toBe('untested');
    expect(connState(gemini, passed(gemini))).toBe('connected');
    expect(connState(gemini, passed(gemini, false))).toBe('error');
    expect(connState({ ...gemini, model: 'gemini-pro' }, passed(gemini))).toBe('untested');
    expect(connState(gemini, passed(gemini), true)).toBe('testing');
  });
});

describe('pause labels', () => {
  const now = new Date(2026, 10, 5, 14, 0).getTime();
  it('names the time today, tomorrow at midnight, or the day', () => {
    expect(untilLabel(now + 60 * 60 * 1000, now)).toMatch(/^until (3|15):00/);
    expect(untilLabel(new Date(2026, 10, 6, 0, 0).getTime(), now)).toBe('until tomorrow');
    expect(untilLabel(new Date(2026, 10, 7, 9, 0).getTime(), now)).toMatch(/^until \S+ 0?9:00/);
  });
});
