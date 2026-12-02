/*
  Redraws the buddy pictures in the website's HTML from the engine
  (src/ui/buddy/still.ts), so a page shows the current buddy before
  .output/site/buddy.js swaps in the live one, and without scripts. Run
  `pnpm site:buddies` after changing the buddy's face, rig or folds;
  tests/site-buddies.test.ts fails until you do.
*/

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { redrawStillBuddies } from '../src/ui/buddy/still';

const site = join(import.meta.dirname, '..', 'site');
const pages = readdirSync(site, { recursive: true, encoding: 'utf8' }).filter((p) => p.endsWith('.html'));
for (const page of pages) {
  const file = join(site, page);
  const html = readFileSync(file, 'utf8');
  const next = redrawStillBuddies(html);
  if (next !== html) {
    writeFileSync(file, next);
    console.log(`Redrew the buddies in ${relative(process.cwd(), file)}`);
  }
}
