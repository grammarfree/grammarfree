import { afterAll, beforeAll, expect, it } from 'vitest';
import { stageAndServe, type StagedSite } from './helpers/site';

let site: StagedSite;
let base: string;
beforeAll(async () => {
  site = await stageAndServe();
  base = site.base;
}, 60_000);
afterAll(() => site?.stop());
it('serves directory indexes and preserves queries through canonical redirects', async () => {
  for (const [from, to] of [['/docs', '/docs/'], ['/docs/index.html', '/docs/'], ['/start.html', '/start'], ['/docs/checks/', '/docs/checks']]) {
    const response = await fetch(base + from + '?source=test', { redirect: 'manual' });
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(to + '?source=test');
    expect((await fetch(base + to)).status).toBe(200);
  }
});
it('keeps nested missing routes as 404 and the comment frame available', async () => {
  const missing = await fetch(base + '/docs/not-a-page');
  expect(missing.status).toBe(404);
  expect(await missing.text()).toContain('href="/site.css"');
  expect(await (await fetch(base + '/frame')).text()).toContain('id="comment"');
  // A trailing slash on a page that doesn't exist is a 404, not a redirect to another 404.
  const slashed = await fetch(base + '/docs/not-a-page/', { redirect: 'manual' });
  expect(slashed.status).toBe(404);
});
it('serves the buddy lab noindexed inside the shared header and footer', async () => {
  const response = await fetch(base + '/buddy-lab');
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('<meta name="robots" content="noindex">');
  expect(html).toContain('class="site-head"');
  expect(html).toContain('class="site-foot"');
  expect(html).toContain('src="/buddy-lab.js"');
});
