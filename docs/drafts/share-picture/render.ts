/*
  Renders page.html to light.png and dark.png (1200 x 630) beside it. From the repository root:

    pnpm exec jiti docs/drafts/share-picture/render.ts

  Needs Playwright's Chromium (`pnpm exec playwright-core install chromium-headless-shell`) or a
  Chromium binary named in GF_BUDDY_CHROMIUM, as `pnpm buddy:sweep` does.
*/

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { stillBuddy } from '../../../src/ui/buddy/still';

const here = import.meta.dirname;
const browser = await chromium.launch({ executablePath: process.env.GF_BUDDY_CHROMIUM || undefined });
try {
  for (const colorScheme of ['light', 'dark'] as const) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme });
    await page.goto(pathToFileURL(join(here, 'page.html')).href);
    // The site header's buddy, drawn by the engine for the size it is shown at.
    await page.locator('#buddy').evaluate((el, svg) => { el.innerHTML = svg; }, stillBuddy('clear', 'share', '', null, 192));
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].map((f) => f.status);
    });
    if (!fonts.length || fonts.some((s) => s !== 'loaded')) throw new Error(`Atkinson did not load: ${fonts}`);
    // Everything stays inside the centred square, with room to spare.
    for (const part of ['.gf-buddy', '.hero-voice', 'h1', '.name']) {
      const b = (await page.locator(part).boundingBox())!;
      if (b.x < 285 + 24 || b.x + b.width > 915 - 24 || b.y < 40 || b.y + b.height > 590) {
        throw new Error(`${part} is too close to an edge: ${JSON.stringify(b)}`);
      }
      console.log(colorScheme, part, JSON.stringify(b));
    }
    await page.screenshot({ path: join(here, `${colorScheme}.png`) });
    await page.close();
  }
} finally {
  await browser.close();
}
