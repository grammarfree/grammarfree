// Real playback under a fake clock: frames are exact, so a filmstrip is repeatable.
// node live.mjs outDir name "query" action stepMs frames [settleMs] [viewportW viewportH]
//   action: mood=<value> | pose=<value> | none | count+ | count-
import fs from 'node:fs';
import { open, BASE, stage } from './lib.mjs';
const [out, name, query, action, stepMs, frames, settle = '3000', vw = '900', vh = '600', skip = '0'] = process.argv.slice(2);
fs.mkdirSync(`${out}/${name}`, { recursive: true });
const { browser, page } = await open({ dpr: 1, width: Number(vw), height: Number(vh) });
await page.addInitScript(() => { let a = 12345; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
await page.goto(`${BASE}/buddy-lab?${query}`);
await page.waitForSelector('[data-testid=stage] svg.gf-buddy');
await page.clock.runFor(Number(settle));
// Stop real time: from here the clock only moves when told to.
await page.clock.pauseAt(new Date(Date.parse('2026-01-01T00:10:00Z')));
await page.clock.runFor(500);
const [kind, value] = action.split('=');
if (kind === 'mood') await page.getByLabel('Mood', { exact: true }).selectOption(value);
else if (kind === 'pose') await page.getByLabel('Model', { exact: true }).selectOption(value);
else if (kind === 'count+') await page.getByRole('button', { name: 'New suggestion' }).click();
if (Number(skip)) await page.clock.runFor(Number(skip));
const box = await stage(page).boundingBox();
const pad = 0.18 * box.width;
const clip = { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad };
for (let i = 0; i < Number(frames); i++) {
  await page.clock.runFor(Number(stepMs));
  await page.screenshot({ path: `${out}/${name}/${String(i).padStart(3, '0')}.png`, clip });
}
console.log(name, 'stage', box.width, 'frames', frames);
await browser.close();
