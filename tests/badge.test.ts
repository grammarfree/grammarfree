import { describe, expect, it } from 'vitest';
import { buttonState } from '../src/core/badge';

const on = { enabled: true, pausedUntil: null, disabledSites: [] as string[], sitePauses: {} as Record<string, number> };
const now = 1_000_000;

describe('the toolbar button state', () => {
  it('has no badge while grammarfree is on', () => {
    expect(buttonState(on, 'example.com', now)).toEqual({ on: true, title: 'grammarfree', badge: '' });
    expect(buttonState(on, '', now).badge).toBe('');
  });

  it('shows || when paused until resumed, for every site and for the default button', () => {
    const s = { ...on, enabled: false };
    expect(buttonState(s, 'example.com', now)).toEqual({ on: false, title: 'grammarfree is paused', badge: '||' });
    expect(buttonState(s, '', now).badge).toBe('||');
  });

  it('shows || while a timed pause runs and clears when it ends', () => {
    const s = { ...on, pausedUntil: now + 1000 };
    expect(buttonState(s, 'example.com', now).badge).toBe('||');
    expect(buttonState(s, 'example.com', now + 1000).badge).toBe('');
    expect(buttonState(s, 'example.com', now + 1000).on).toBe(true);
  });

  it('shows || on a paused site only', () => {
    const s = { ...on, sitePauses: { 'a.com': now + 5000 } };
    expect(buttonState(s, 'a.com', now)).toEqual({ on: false, title: 'grammarfree is paused on a.com', badge: '||' });
    expect(buttonState(s, 'b.com', now).badge).toBe('');
    expect(buttonState(s, 'a.com', now + 5000).badge).toBe('');
    expect(buttonState(s, '', now).badge).toBe('');
  });

  it('shows off on a site the user switched off, and not elsewhere', () => {
    const s = { ...on, disabledSites: ['a.com'] };
    expect(buttonState(s, 'a.com', now)).toEqual({ on: false, title: 'grammarfree is off on a.com', badge: 'off' });
    expect(buttonState(s, 'b.com', now).badge).toBe('');
  });

  it('puts a global pause ahead of a site being off', () => {
    const s = { ...on, enabled: false, disabledSites: ['a.com'] };
    expect(buttonState(s, 'a.com', now).badge).toBe('||');
  });
});
