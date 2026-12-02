import { chromium } from 'playwright-core';
export const EXE = process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1246/chrome-headless-shell-linux64/chrome-headless-shell';
export const BASE = process.env.BASE || 'http://127.0.0.1:4391';
export async function open({ width = 1400, height = 900, dpr = 2, reducedMotion = 'no-preference', colorScheme = 'light' } = {}) {
  const browser = await chromium.launch({ executablePath: EXE, headless: true });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, reducedMotion, colorScheme });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
  return { browser, ctx, page };
}
/** Set the toolbar scrubber (0..1000) the way a drag would. */
export async function setSlider(page, v) {
  await page.evaluate((v) => {
    const el = document.querySelector('input.tb-scrub');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);
  // two frames so the runner paints
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}
export const stage = (page) => page.locator('[data-testid=stage] svg.gf-buddy');
