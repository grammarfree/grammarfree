import fs from 'node:fs';
import { open, BASE, stage } from './lib.mjs';
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const POSES = ['flat','dogear','grip','peek','half','hat','plane','fan','droop','crane','boat','helmet','teller','rabbit','fox','fish','tulip','penguin','lotus','butterfly'];
const MOODS = ['clear','checking','curious','surprised','asleep','error','done'];
const ready = async (page) => { await page.waitForSelector('[data-testid=stage] svg.gf-buddy'); await page.waitForTimeout(250); };
for (const scheme of ['light', 'dark']) {
  const { browser, page } = await open({ dpr: 2, colorScheme: scheme, width: 1500, height: 1000 });
  // Gallery tabs as contact sheets.
  await page.goto(`${BASE}/buddy-lab?motion=still&pose=crane&fold=1`); await ready(page);
  for (const tab of ['Sequence', 'Moods', 'Models', 'Moods × models', 'Sizes']) {
    await page.getByRole('tab', { name: tab, exact: true }).click(); if (tab !== 'Sizes' && tab !== 'Sequence') await page.waitForTimeout(200);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/tab-${tab.replace(/[^a-z]/gi, '').toLowerCase()}-${scheme}.png`, fullPage: false });
  }
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  if (scheme === 'light') {
    for (const pose of POSES) {
      await page.goto(`${BASE}/buddy-lab?motion=still&pose=${pose}&fold=1`); await ready(page);
      await stage(page).screenshot({ path: `${out}/pose-${pose}.png` });
    }
  }
  for (const mood of MOODS) {
    await page.goto(`${BASE}/buddy-lab?motion=still&mood=${mood}`); await ready(page);
    await stage(page).screenshot({ path: `${out}/mood-${mood}-${scheme}.png` });
  }
  for (const pose of ['crane', 'plane', 'fan']) {
    await page.goto(`${BASE}/buddy-lab?motion=still&pose=${pose}&fold=1`); await ready(page);
    await stage(page).screenshot({ path: `${out}/pose-${pose}-${scheme}.png` });
  }
  await browser.close();
}
// Paper colours on the crane and the note.
{
  const { browser, page } = await open({ dpr: 2 });
  for (const paper of ['tangerine','coral','bubblegum','lilac','sky','mint']) {
    await page.goto(`${BASE}/buddy-lab?motion=still&pose=crane&fold=1&paper=${paper}`); await ready(page);
    await stage(page).screenshot({ path: `${out}/crane-${paper}.png` });
    await page.goto(`${BASE}/buddy-lab?motion=still&mood=curious&paper=${paper}`); await ready(page);
    await stage(page).screenshot({ path: `${out}/curious-${paper}.png` });
  }
  await browser.close();
}
console.log('done');
