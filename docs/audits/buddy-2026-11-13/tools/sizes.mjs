// The Sizes tab (16..48px, the product's corner sizes) for several held models and moods, at 3x so pixels can be judged.
import { open, BASE } from './lib.mjs';
const out = process.argv[2];
const { browser, page } = await open({ dpr: 3, width: 1100, height: 520 });
const cases = [['crane', 'pose=crane&fold=1'], ['crane-mid', 'pose=crane&fold=0.5'], ['fan', 'pose=fan&fold=1'], ['grip-checking', 'mood=checking'], ['ideas', 'mood=curious'], ['asleep', 'mood=asleep'], ['error', 'mood=error'], ['clear', 'mood=clear'], ['done-still', 'mood=done']];
let first = true;
for (const [name, q] of cases) {
  await page.goto(`${BASE}/buddy-lab?motion=still&${q}`);
  await page.waitForSelector('.lab');
  await page.waitForTimeout(250);
  if (first) { await page.getByRole('tab', { name: 'Sizes', exact: true }).click(); first = false; await page.waitForTimeout(200); }
  const el = page.locator('.lab-sizes');
  await el.screenshot({ path: `${out}/sizes-${name}.png` });
}
await page.getByRole('tab', { name: 'Preview', exact: true }).click();
await browser.close();
