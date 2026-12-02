import { describe, expect, it, vi } from 'vitest';

describe('buddy ids', () => {
  it('never repeat within a bundle', async () => {
    const { buddyId } = await import('../src/ui/buddy/ids');
    const ids = Array.from({ length: 50 }, buddyId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^gf-buddy-[a-z0-9]{6}-\d+$/);
  });

  it('differ between two bundles on one page', async () => {
    // The site's buddy.js and the buddy lab each carry their own copy; both start counting at 1.
    vi.resetModules();
    const a = (await import('../src/ui/buddy/ids')).buddyId();
    vi.resetModules();
    const b = (await import('../src/ui/buddy/ids')).buddyId();
    expect(a).toMatch(/-1$/);
    expect(b).toMatch(/-1$/);
    expect(a).not.toBe(b);
  });
});
