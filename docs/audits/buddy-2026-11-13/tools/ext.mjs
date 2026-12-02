import { chromium } from 'playwright-core';
import fs from 'node:fs';
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const exe = process.env.HOME + '/.cache/ms-playwright/chromium-1246/chrome-linux64/chrome';
const ext = '/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/.output/chrome-mv3';
const ctx = await chromium.launchPersistentContext('/tmp/claude-1000/-home-hayden--t3-worktrees-grammarfree-fleet-fleet-hw9tbarq74-ccafd632cfe56364/b2a3f964-8b4f-4fe3-89e9-df2bf7434527/scratchpad/pw/profile-' + Date.now(), { executablePath: exe, headless: false, args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'], viewport: { width: 1100, height: 800 }, deviceScaleFactor: 3 });
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => null);
console.log('service worker', sw?.url());
const id = sw ? new URL(sw.url()).host : null;
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4391/try');
await page.waitForTimeout(2500);
await page.screenshot({ path: out + '/try-initial.png' });
const fields = await page.evaluate(() => [...document.querySelectorAll('textarea, [contenteditable=true], input[type=text]')].map((e) => e.tagName + '#' + e.id + '.' + e.className));
console.log('fields', fields);
const field = page.locator('textarea, [contenteditable=true]').first();
await field.click();
await page.keyboard.press('Control+A');
await page.keyboard.type('I has a apple and their going to the stoer tomorow. This sentense have many erors.', { delay: 5 });
for (const [name, wait] of [['typing-0.3s', 300], ['typing-1.5s', 1200], ['typing-4s', 2500]]) {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: out + '/try-' + name + '.png' });
}
console.log('hosts', await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.shadowRoot || e.tagName.includes('-')).map((e) => e.tagName).slice(0, 10)));
if (id) {
  const pop = await ctx.newPage();
  await pop.setViewportSize({ width: 380, height: 600 });
  await pop.goto(`chrome-extension://${id}/popup.html`);
  await pop.waitForTimeout(1500);
  await pop.screenshot({ path: out + '/popup.png' });
  await pop.goto(`chrome-extension://${id}/options.html`);
  await pop.setViewportSize({ width: 1000, height: 900 });
  await pop.waitForTimeout(1500);
  await pop.screenshot({ path: out + '/options.png', fullPage: true });
}
await ctx.close();
