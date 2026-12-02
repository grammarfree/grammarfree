import { describe, expect, it, vi } from 'vitest';
import {
  checkForUpdate,
  compareVersions,
  dismissUpdate,
  getUpdateStatus,
  isStoreInstall,
  parseVersion,
  RELEASES_URL,
  UPDATE_CHECK_MS,
  type UpdateKV,
} from '../src/core/updates';

function memoryKV(): UpdateKV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (k) => ({ [k]: data[k] }),
    set: async (o) => void Object.assign(data, o),
  };
}

const okJson = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('version comparison', () => {
  it('parses plain x.y.z versions with or without a leading v and ignores prereleases', () => {
    expect(parseVersion('0.1.0')).toEqual([0, 1, 0]);
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('v1.2.3-beta.1')).toBeNull();
    expect(parseVersion('not-a-version')).toBeNull();
  });

  it('orders versions semantically', () => {
    expect(compareVersions('0.1.1', '0.1.0')).toBeGreaterThan(0);
    expect(compareVersions('v0.2.0', '0.1.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.1.0', '0.1.1')).toBeLessThan(0);
  });
});

describe('isStoreInstall', () => {
  it('detects Chrome Web Store installs by manifest update_url', () => {
    expect(isStoreInstall({ update_url: 'https://clients2.google.com/service/update2/crx' })).toBe(true);
    expect(isStoreInstall({})).toBe(false);
  });
});

describe('update checks', () => {
  it('never fetches for Chrome Web Store installs', async () => {
    const f = vi.fn();
    const res = await checkForUpdate({ storeManaged: true, current: '0.1.0', fetch: f, kv: memoryKV() });
    expect(res).toEqual({ current: '0.1.0', storeManaged: true, update: null });
    expect(f).not.toHaveBeenCalled();
  });

  it('surfaces a newer stable GitHub Release and throttles repeat checks for 24h', async () => {
    const kv = memoryKV();
    const f = vi.fn().mockResolvedValue(
      okJson({ tag_name: 'v0.1.2', html_url: 'https://github.com/grammarfree/grammarfree/releases/tag/v0.1.2' }),
    );
    const first = await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: f, kv, now: 1_000 });
    expect(first.update).toEqual({
      version: '0.1.2',
      url: 'https://github.com/grammarfree/grammarfree/releases/tag/v0.1.2',
      checkedAt: 1_000,
    });
    expect(f).toHaveBeenCalledTimes(1);

    // Within 24h, returns cached result without fetching again.
    const second = await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: f, kv, now: 1_000 + UPDATE_CHECK_MS - 1 });
    expect(second.update?.version).toBe('0.1.2');
    expect(f).toHaveBeenCalledTimes(1);

    // After 24h, checks again.
    f.mockResolvedValueOnce(okJson({ tag_name: 'v0.1.2', html_url: 'https://github.com/grammarfree/grammarfree/releases/tag/v0.1.2' }));
    await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: f, kv, now: 1_000 + UPDATE_CHECK_MS });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('ignores drafts, prereleases, and non-grammarfree URLs', async () => {
    const kv = memoryKV();
    const draft = vi.fn().mockResolvedValue(okJson({ tag_name: 'v0.2.0', prerelease: true }));
    expect((await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: draft, kv, now: 1_000 })).update).toBeNull();

    const oddUrl = vi.fn().mockResolvedValue(okJson({ tag_name: 'v0.2.0', html_url: 'https://evil.example/dl' }));
    const res = await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: oddUrl, kv, now: 1_000, force: true });
    expect(res.update?.url).toBe(RELEASES_URL);
  });

  it('hides a dismissed version until a newer version ships or the user checks manually', async () => {
    const kv = memoryKV();
    const f = vi.fn().mockResolvedValue(okJson({ tag_name: 'v0.1.1', html_url: 'https://github.com/grammarfree/grammarfree/releases/tag/v0.1.1' }));
    await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: f, kv, now: 1_000 });
    await dismissUpdate('0.1.1', kv);
    expect((await getUpdateStatus({ storeManaged: false, current: '0.1.0', kv })).update).toBeNull();

    // A newer release re-surfaces the notice.
    f.mockResolvedValueOnce(okJson({ tag_name: 'v0.1.2', html_url: 'https://github.com/grammarfree/grammarfree/releases/tag/v0.1.2' }));
    const next = await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: f, kv, now: 1_000 + UPDATE_CHECK_MS });
    expect(next.update?.version).toBe('0.1.2');
  });

  it('fails quietly when offline or rate-limited', async () => {
    const kv = memoryKV();
    const offline = vi.fn().mockRejectedValue(new TypeError('offline'));
    const res = await checkForUpdate({ storeManaged: false, current: '0.1.0', fetch: offline, kv, now: 1_000 });
    expect(res).toEqual({ current: '0.1.0', storeManaged: false, update: null });
  });
});
