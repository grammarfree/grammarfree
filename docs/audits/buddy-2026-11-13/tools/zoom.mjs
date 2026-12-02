// zoom.mjs out.png "query" x0 y0 x1 y1 (fractions of the stage) [dpr]
import { open, BASE, stage } from './lib.mjs';
const [out, query, x0, y0, x1, y1, dpr = '5'] = process.argv.slice(2);
const { browser, page } = await open({ dpr: Number(dpr) });
await page.goto(`${BASE}/buddy-lab?${query}`);
await page.waitForSelector('[data-testid=stage] svg.gf-buddy');
await page.waitForTimeout(300);
const b = await stage(page).boundingBox();
await page.screenshot({ path: out, clip: { x: b.x + b.width * x0, y: b.y + b.height * y0, width: b.width * (x1 - x0), height: b.height * (y1 - y0) } });
await browser.close();
