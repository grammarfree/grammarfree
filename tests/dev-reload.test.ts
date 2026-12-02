import { describe, expect, it } from 'vitest';
import { isTestHost } from '../src/dev/reload';

describe('dev reload hook', () => {
  it('accepts only local test hosts', () => {
    for (const host of ['localhost', '127.0.0.1', 'gf-beta.local', 'grammarfree-site.local']) {
      expect(isTestHost(host)).toBe(true);
    }
    for (const host of ['docs.google.com', 'mail.google.com', 'local', 'example.local.evil.com', 'localhost.example.com', '']) {
      expect(isTestHost(host)).toBe(false);
    }
  });

  it('is off outside test builds', () => {
    expect(__GF_DEV_RELOAD__).toBe(false);
  });
});
