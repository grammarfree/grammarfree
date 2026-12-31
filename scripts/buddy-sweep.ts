/*
  `pnpm buddy:sweep`: the buddy as the browser paints it, measured in pixels. Headless only.

  It builds and serves the site, opens it in headless Chromium and takes four kinds of picture:

    scrub     Each model held in the lab in Still mode and dragged through its folds with the toolbar scrubber, one
              screenshot per position: how much every step changes, where a step is a pop, and whether a face or a
              half-faded pad is ever painted on folding paper.
    product   What the product plays. A mood is set on the lab's stage (the Buddy component at a size with depth) and
              on the home page's own buddy (.output/site/buddy.js at its real size), under a paused clock stepped one frame
              at a time, so every picture is an exact, repeatable frame. Checked at each hand-off between the note
              and a fold: no face on the fold, no ghost of the pad, no pop when the sheet is recut, no blank rest.
    moods     Every mood held still, light and dark, and at the corner sizes (16 to 48 pixels).
    ext       The real extension, loaded unpacked in headless Chromium, with its corner buddy filmed on /try while
              a mistake is typed. Needs a build in .output (`pnpm build`); skipped without one.

  Results go to .output/buddy-sweep/<label>/ (report.md, report.json, CSVs, frames and contact sheets). A check that
  fails is an error unless it is listed in KNOWN with the audit package that will fix it; one listed there that
  passes is an error too, so the list cannot go stale.

    pnpm buddy:sweep                              everything, label "run"
    pnpm buddy:sweep --label before               keep this run under a name
    pnpm buddy:sweep --only scrub --models crane,fan --step 2
    pnpm buddy:sweep --only product --scenarios done-held,mistake
    pnpm buddy:sweep --base https://<preview>     measure a deployed site instead of building this checkout
    pnpm buddy:sweep --compare before after       two kept runs against each other: their checks side by side, their
                                                  films' sheets paired, pixel differences for stills and scrubs

  Other flags: --frames keeps every scrub frame (not only the key ones), --no-build serves site/ as it is,
  --strict treats known failures as errors. GF_BUDDY_CHROMIUM picks the browser binary; otherwise Playwright's own
  Chromium or the newest one in its cache is used (`pnpm exec playwright-core install chromium-headless-shell`).
*/
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import { MOODS } from '../src/ui/buddy/clips';
import { build } from '../src/ui/buddy/origami';
import { buildSculpt } from '../src/ui/buddy/sculpt';
import { POSES, type LabPoseName } from '../src/lab/models';
import { SCENARIOS, shotsOf, type Scenario } from '../tests/helpers/buddy-play';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Checks the product is known to fail, by check id or `id:subject`, with the audit package that fixes each
 * (docs/audits/buddy-2026-11-13/report.md). A package removes its own entries in the change that fixes them.
 */
const KNOWN: Record<string, string> = {
  // Package 2 (honest hand-offs) emptied its entries: no face on a folding sculpture (audit V1), no ghost of the
  // pad (V2), no blank square held before the note comes back and no pop at the recut (V3).
  // Package 6 emptied its own: the boat no longer reorders its flat layers as the hull opens.
};

// --- Arguments -------------------------------------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const value = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const list = (name: string) => value(name)?.split(',').filter(Boolean);
const say = (s = '') => process.stdout.write(`${s}\n`);

const PARTS = ['scrub', 'product', 'moods', 'ext'] as const;
type Part = (typeof PARTS)[number];
const only = (list('only') as Part[] | undefined) ?? [...PARTS];
/** The lab models the audit swept, and the folds the product plays. */
const MODELS = (list('models') as LabPoseName[] | undefined) ?? ['crane', 'fan', 'plane', 'helmet', 'fuji', 'boat', 'butterfly', 'cup', 'cicada', 'cat', 'pinwheel', 'masu', 'swan', 'orizuru', 'grip', 'tucked', 'droop'];
/**
 * Where the scrubber stops for a model. Every single fold gets at least 36 pictures, whatever model it belongs to and
 * however many share its step: at one stride for all, each of the crane's 22 steps had 11, and its honest motion
 * counted as pops. `--step` sets one stride instead.
 */
function stopsOf(model: LabPoseName): number[] {
  const every = value('step');
  if (every) return Array.from({ length: Math.floor(1000 / Number(every)) + 1 }, (_, i) => i * Number(every));
  const steps = build(model).groups.length || 1;
  const sculpt = POSES[model].sculpt;
  const beats = sculpt && buildSculpt(sculpt).beats;
  const stops = [1000];
  for (let k = 0; k < steps; k++) {
    const n = Math.max(Math.ceil(250 / steps), 36 * (beats?.[k]?.length ?? 1));
    for (let i = 0; i < n; i++) stops.push((1000 * (k + i / n)) / steps);
  }
  return stops.sort((a, b) => a - b);
}
const PRODUCT = list('scenarios') ?? ['arrive', 'checking', 'mistake', 'error', 'paused', 'done', 'done-held', 'done-then-checking'];
const outRoot = resolve(root, value('out') ?? '.output/buddy-sweep');
const label = value('label') ?? 'run';
const out = join(outRoot, label);

// --- PNG -------------------------------------------------------------------------------------------------------------

interface Image {
  width: number;
  height: number;
  /** RGBA, one byte each. */
  data: Uint8Array;
}

/** Decode a PNG as Chromium writes them (8 bits a channel, RGB or RGBA, not interlaced). */
function decode(png: Buffer): Image {
  let at = 8;
  let [width, height, type] = [0, 0, 6];
  const idat: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const kind = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') {
      [width, height, type] = [body.readUInt32BE(0), body.readUInt32BE(4), body[9]!];
      if (body[8] !== 8 || (type !== 2 && type !== 6) || body[12] !== 0) throw new Error('unsupported PNG (need 8-bit RGB or RGBA, not interlaced)');
    } else if (kind === 'IDAT') idat.push(body);
    at += 12 + length;
  }
  const bpp = type === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[to + x - bpp]! : 0;
      const b = y ? rows[to + x - stride]! : 0;
      const c = x >= bpp && y ? rows[to + x - stride - bpp]! : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[to + x] = (raw[from + x]! + add) & 255;
    }
  }
  if (bpp === 4) return { width, height, data: rows };
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([rows[i * 3]!, rows[i * 3 + 1]!, rows[i * 3 + 2]!, 255], i * 4);
  return { width, height, data };
}

let subVisibleTotal = 0;

interface Diff {
  subVisible: number;
  /** Pixels whose colour moved by more than 8 of 255 in some channel, and by more than 60. */
  changed: number;
  big: number;
  /** The total movement, summed over pixels (the largest channel's). */
  sum: number;
  /** `sum` with the unseen two levels taken off every pixel, so it grows evenly as a shade moves faster instead of leaping when a panel goes from two levels to three. */
  over: number;
  /** Pixels that moved a little (3 to 8 levels): rounding to whole levels alone can add one to each. */
  mild: number;
}
function diff(a: Image, b: Image): Diff {
  if (a.width !== b.width || a.height !== b.height) return { subVisible: 0, changed: a.width * a.height, big: a.width * a.height, sum: a.width * a.height * 255, over: a.width * a.height * 253, mild: 0 };
  let [changed, big, sum, over, mild, subVisible] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i]! - b.data[i]!), Math.abs(a.data[i + 1]! - b.data[i + 1]!), Math.abs(a.data[i + 2]! - b.data[i + 2]!), Math.abs(a.data[i + 3]! - b.data[i + 3]!));
    if (d <= 2) {
      if (d > 0) subVisible++;
      continue;
    }
    if (d > 8) changed++;
    else mild++;
    if (d > 60) big++;
    sum += d;
    over += d - 2;
  }
  subVisibleTotal += subVisible;
  return { changed, big, sum, over, mild, subVisible };
}
/** The most opaque pixel of a picture taken with no background, 0 to 1, and how many pixels are painted at all. */
function alphaOf(img: Image) {
  let [most, painted] = [0, 0];
  for (let i = 3; i < img.data.length; i += 4) {
    if (img.data[i]! > most) most = img.data[i]!;
    if (img.data[i]! > 12) painted++;
  }
  return { most: most / 255, painted };
}

// --- The browser and the site ----------------------------------------------------------------------------------------

function findBrowser(full = false): string {
  const env = process.env.GF_BUDDY_CHROMIUM;
  if (env) {
    if (!existsSync(env)) throw new Error(`GF_BUDDY_CHROMIUM does not exist: ${env}`);
    return env;
  }
  const own = chromium.executablePath();
  if (own && existsSync(own)) return own;
  const caches = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), '.cache/ms-playwright'), join(homedir(), 'Library/Caches/ms-playwright')].filter((p): p is string => !!p && existsSync(p));
  const names = full ? ['chrome', 'Chromium'] : ['chrome-headless-shell', 'headless_shell', 'chrome', 'Chromium'];
  for (const cache of caches) {
    const builds = readdirSync(cache)
      .filter((d) => (full ? /^chromium-\d+$/ : /^chromium(_headless_shell)?-\d+$/).test(d))
      .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()) || (a.includes('shell') ? -1 : 1));
    for (const build of builds) {
      for (const name of names) {
        const hit = execFileSync('find', [join(cache, build), '-type', 'f', '-name', name], { encoding: 'utf8' }).split('\n').find(Boolean);
        if (hit) return hit;
      }
    }
  }
  throw new Error(`no ${full ? 'full ' : ''}Chromium found. Install one with\n  pnpm exec playwright-core install ${full ? 'chromium' : 'chromium-headless-shell'}\nor set GF_BUDDY_CHROMIUM to a Chromium binary.`);
}

let server: ChildProcess | null = null;
async function serve(): Promise<string> {
  const given = value('base');
  if (given) return given.replace(/\/$/, '');
  if (!flag('no-build')) {
    say('building the site (pnpm build:site)');
    execFileSync('pnpm', ['build:site'], { cwd: root, stdio: 'pipe' });
  }
  return new Promise((done, fail) => {
    // Port 0: the system picks a free one, and serve-site.mjs prints the address it got.
    server = spawn(process.execPath, [join(root, 'scripts/serve-site.mjs')], { cwd: root, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
    server.stdout!.on('data', (chunk: Buffer) => {
      const hit = /GRAMMARFREE_SITE_URL=(\S+)/.exec(String(chunk));
      if (hit) done(hit[1]!);
    });
    server.on('exit', (code) => fail(new Error(`the site server stopped (${code})`)));
  });
}

interface Shooter {
  browser: Browser;
  page: Page;
}
async function open(browser: Browser, { width = 1400, height = 900, dpr = 1, colorScheme = 'light' as 'light' | 'dark', reducedMotion = 'no-preference' as 'no-preference' | 'reduce' } = {}): Promise<Shooter> {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme, reducedMotion });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => say(`  page error: ${e.message}`));
  return { browser, page };
}

/**
 * Rules that show one layer of the buddy on its own, switched by an attribute on <html>. The face is hidden at each
 * <use> that prints it: a rule on the shared face group in <defs> does not reach its copies.
 */
const ISOLATE = `
html[data-gf-iso="noface"] .gf-buddy use { visibility: hidden !important; }
html[data-gf-iso="pad"], html[data-gf-iso="pad"] body { background: transparent !important; }
html[data-gf-iso="pad"] body * { visibility: hidden !important; }
html[data-gf-iso="pad"] .gf-buddy { filter: none !important; }
html[data-gf-iso="pad"] .gf-buddy [data-part^="sheet"] { visibility: visible !important; }
`;
const isolate = (page: Page, mode: string | null) =>
  page.evaluate((m) => (m ? document.documentElement.setAttribute('data-gf-iso', m) : document.documentElement.removeAttribute('data-gf-iso')), mode);

type Clip = { x: number; y: number; width: number; height: number };
async function clipOf(page: Page, selector: string, pad: number): Promise<Clip> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`nothing matches ${selector}`);
  const m = pad * box.width;
  return { x: Math.max(0, box.x - m), y: Math.max(0, box.y - m), width: box.width + 2 * m, height: box.height + 2 * m };
}

/** What the buddy's own SVG says about a frame: enough to know which pictures are worth taking, and what state the paper is in. */
interface Probe {
  /** Panels drawn: 1 for the flat note, a few for a fold that keeps its face, more for a sculpture. */
  slots: number;
  /** How strongly a face is printed, 0 if none. */
  face: number;
  /** The opacity the pad's sheets are drawn at. */
  pad: number[];
  /** How far the paper's bounding box is from the flat square, in sheet units. */
  off: number;
}
const probe = (page: Page, selector: string): Promise<Probe> =>
  page.evaluate((sel) => {
    const svg = document.querySelector(sel)!;
    const num = (el: Element | null, name: string) => (el?.getAttribute(name) === null || el === null ? 1 : Number(el.getAttribute(name)));
    const look = svg.querySelector('[data-part="look"]');
    const slots = [...svg.querySelectorAll('g[data-part]')].filter((g) => /^s\d+$/.test(g.getAttribute('data-part')!) && g.getAttribute('display') !== 'none');
    let face = 0;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const g of slots) {
      const use = g.querySelector('use');
      if (use && use.getAttribute('display') !== 'none') face = Math.max(face, num(look, 'opacity') * num(use, 'opacity'));
      const n = (g.querySelector('path')?.getAttribute('d') ?? '').match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
      for (let i = 0; i + 1 < n.length; i += 2) [x0, y0, x1, y1] = [Math.min(x0, n[i]!), Math.min(y0, n[i + 1]!), Math.max(x1, n[i]!), Math.max(y1, n[i + 1]!)];
    }
    const off = Math.max(Math.abs(x0 - 3.5), Math.abs(y0 - 3.5), Math.abs(x1 - 20.5), Math.abs(y1 - 20.5));
    return { slots: slots.length, face, pad: [0, 1].map((i) => num(svg.querySelector(`[data-part="sheet${i}"]`), 'opacity')), off };
  }, selector);

/** How many panels the note and each fold that keeps its face are drawn in. No faceless model the product folds has as few. */
const FACED = new Set((['flat', 'grip', 'tucked', 'droop'] as const).map((name) => build(name).facets.length));
/** A model with no face, by how many panels it is drawn in. */
const sculpture = (p: Probe) => !FACED.has(p.slots);
/** Folding: some panel has left the flat square. */
const OFF = 0.05;

interface Measured {
  image: Image;
  png: Buffer;
  /** Pixels the face changes. */
  facePx: number;
  /** The pad on its own: its most opaque pixel (0 to 1) and how many pixels it paints. */
  padAlpha: number;
  padPx: number;
  probe: Probe;
}
/** One frame: the picture, and the layers worth separating out of it. */
async function measure(page: Page, selector: string, clip: Clip): Promise<Measured> {
  const p = await probe(page, selector);
  const png = await page.screenshot({ clip });
  const image = decode(png);
  let facePx = 0;
  let isolated = false;
  if (p.face > 0.004) {
    await isolate(page, 'noface');
    isolated = true;
    facePx = diff(image, decode(await page.screenshot({ clip }))).changed;
  }
  let [padAlpha, padPx] = [0, 0];
  if (Math.max(...p.pad) > 0.004) {
    await isolate(page, 'pad');
    isolated = true;
    const alpha = alphaOf(decode(await page.screenshot({ clip, omitBackground: true })));
    [padAlpha, padPx] = [alpha.most, alpha.painted];
  }
  // Always put the page back: the next frame's picture must be of the whole buddy.
  if (isolated) await isolate(page, null);
  return { image, png, facePx, padAlpha, padPx, probe: p };
}

/** Lay pictures out as one labelled sheet, drawn by the browser. */
async function sheet(browser: Browser, file: string, items: { label: string; png: Buffer }[], { cols = 8, cell = 180 } = {}) {
  if (!items.length) return;
  const ctx = await browser.newContext({ viewport: { width: cols * (cell + 8) + 16, height: 600 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const figures = items.map((it) => `<figure><figcaption>${it.label}</figcaption><img src="data:image/png;base64,${it.png.toString('base64')}"></figure>`).join('');
  await page.setContent(
    `<style>body{margin:8px;font:11px/1.3 ui-monospace,monospace;background:#fff;color:#111;display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:8px}` +
      `figure{margin:0}img{width:${cell}px;height:${cell}px;object-fit:contain;image-rendering:auto;background:#f3f4f6;display:block}</style>${figures}`,
  );
  mkdirSync(dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: true });
  await ctx.close();
}

// --- Checks ----------------------------------------------------------------------------------------------------------

interface Check {
  id: string;
  subject: string;
  ok: boolean;
  detail: string;
}
const checks: Check[] = [];
const check = (id: string, subject: string, faults: string[], pass = 'none') =>
  checks.push({ id, subject, ok: !faults.length, detail: faults.length ? `${faults.slice(0, 4).join('; ')}${faults.length > 4 ? `; and ${faults.length - 4} more` : ''}` : pass });

const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const STAGE = '[data-testid=stage] svg.gf-buddy';
const r1 = (n: number) => Math.round(n * 10) / 10;
const name4 = (n: number) => String(n).padStart(4, '0');

// --- Scrub -----------------------------------------------------------------------------------------------------------

/** Scrubber positions always kept as pictures: the two ends, where the hand-offs are, and a few between. */
const KEY = new Set([0, 4, 8, 12, 16, 20, 40, 60, 80, 100, 152, 200, 300, 400, 500, 600, 700, 800, 900, 940, 960, 980, 992, 1000]);

async function setSlider(page: Page, v: number) {
  await page.evaluate((v) => {
    const el = document.querySelector<HTMLInputElement>('input.tb-scrub')!;
    el.step = 'any';
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);
  // Two frames, so the component has rendered and the runner has painted.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

async function scrub(browser: Browser, base: string) {
  const { page } = await open(browser);
  for (const model of MODELS) {
    const dir = join(out, 'scrub', model);
    mkdirSync(dir, { recursive: true });
    await page.goto(`${base}/buddy-lab?pose=${model}&fold=0&motion=still`);
    await page.waitForSelector(STAGE);
    await page.addStyleTag({ content: ISOLATE });
    await page.waitForTimeout(300);
    const clip = await clipOf(page, STAGE, 0.12);
    const rows: { v: number; subVisible: number; changed: number; big: number; sum: number; over: number; mild: number; facePx: number; padAlpha: number; off: number }[] = [];
    let prev: Image | null = null;
    const faceless = !!POSES[model].faceless;
    const [faced, ghost] = [[] as string[], [] as string[]];
    const strip: { label: string; png: Buffer }[] = [];
    const stops = new Set(stopsOf(model));
    for (const v of [...new Set([...stops, ...KEY])].sort((a, b) => a - b)) {
      await setSlider(page, v);
      const m = await measure(page, STAGE, clip);
      if (flag('frames') || KEY.has(v)) writeFileSync(join(dir, `${name4(r1(v))}.png`), m.png);
      // A still between two stops is only for looking at: measured, it would make one stride shorter than the rest.
      if (!stops.has(v)) continue;
      if (v <= 60 && strip.length < 16) strip.push({ label: `${model} ${r1(v)}`, png: m.png });
      const d = prev ? diff(prev, m.image) : { subVisible: 0, changed: 0, big: 0, sum: 0, over: 0, mild: 0 };
      rows.push({ v, ...d, facePx: m.facePx, padAlpha: m.padAlpha, off: m.probe.off });
      if (faceless && m.probe.off > OFF && m.facePx > 2) faced.push(`${r1(v)}: ${m.facePx} px of face`);
      if (m.padAlpha > 0.06 && m.padAlpha < 0.94) ghost.push(`${r1(v)}: pad at ${Math.round(m.padAlpha * 100)}%`);
      prev = m.image;
    }
    writeFileSync(join(out, 'scrub', `${model}.csv`), 'slider,subVisible,changed,big,sum,facePx,padAlpha,off\n' + rows.map((r) => `${r1(r.v)},${r.subVisible},${r.changed},${r.big},${r.sum},${r.facePx},${r.padAlpha.toFixed(3)},${r.off.toFixed(2)}`).join('\n') + '\n');
    await sheet(browser, join(out, 'strips', `scrub-${model}-start.png`), strip);

    // A pop: a step that changes far more than the steps around it. A tick: the same on a small scale, where a
    // rounded value moves at once while the paper barely does (the count of changed pixels stays level). One level over
    // a whole panel is the least a screen can show, so it is taken off first.
    const moving = rows.slice(1);
    const [pops, ticks] = [[] as string[], [] as string[]];
    for (const [i, r] of moving.entries()) {
      const near = [...moving.slice(Math.max(0, i - 4), i), ...moving.slice(i + 1, i + 5)];
      const [sum, over, changed] = [median(near.map((q) => q.sum)), median(near.map((q) => q.over)), median(near.map((q) => q.changed))];
      if (r.over - r.mild > 2.5 * sum + 40_000) pops.push(`${r1(r.v)}: x${(r.sum / (sum || 1)).toFixed(1)}`);
      else if (r.over - r.mild > 1.8 * over + 4_000 && r.changed < 1.3 * changed + 200) ticks.push(`${r1(r.v)}: x${(r.over / (over || 1)).toFixed(1)}`);
    }
    if (faceless) check('face-on-fold', `scrub ${model}`, faced);
    check('pad-ghost', `scrub ${model}`, ghost);
    check('scrub-pops', `scrub ${model}`, pops);
    check('ticks', `scrub ${model}`, ticks);
    say(`  scrub ${model}: ${rows.length} frames, pops ${pops.length}, ticks ${ticks.length}, face on fold ${faced.length}, pad ghost ${ghost.length}`);
  }
  await page.context().close();
}

// --- Product ---------------------------------------------------------------------------------------------------------

/** One frame of the page's clock, in milliseconds: the runner steps the buddy once per animation frame. */
const FRAME = 16;
/** How many frames running a blank square may be flat before it counts as held. */
const REST = 6;

interface Surface {
  name: string;
  url: string;
  selector: string;
  dpr: number;
  /** Room round the buddy for what is drawn outside its box, as a share of its width. */
  pad: number;
  setMood(page: Page, mood: string): Promise<unknown>;
}
const SURFACES: Surface[] = [
  {
    name: 'lab',
    url: '/buddy-lab',
    selector: STAGE,
    dpr: 1,
    pad: 0.18,
    setMood: (page, mood) => page.getByLabel('Mood', { exact: true }).selectOption(mood),
  },
  {
    // The home page's own buddy, drawn by .output/site/buddy.js at the size the site shows it.
    name: 'site',
    url: '/',
    selector: 'svg.gf-buddy[data-demo-buddy]',
    dpr: 4,
    pad: 0.5,
    setMood: (page, mood) => page.evaluate((m) => document.querySelectorAll<SVGElement>('svg.gf-buddy[data-demo-buddy]').forEach((el) => (el.dataset.mood = m)), mood),
  },
];

async function product(browser: Browser, base: string) {
  const scenarios = PRODUCT.map((name) => {
    const hit = SCENARIOS.find((s) => s.name === name);
    if (!hit) throw new Error(`no scenario called ${name}; there are ${SCENARIOS.map((s) => s.name).join(', ')}`);
    return hit;
  });
  for (const surface of SURFACES) for (const sc of scenarios) await film(browser, base, surface, sc);
}

async function film(browser: Browser, base: string, surface: Surface, sc: Scenario) {
  const subject = `${surface.name} ${sc.name}`;
  const { page } = await open(browser, { dpr: surface.dpr });
  // Each buddy seeds itself from Math.random; a fixed stream makes every run the same film.
  await page.addInitScript(() => {
    let a = 12345;
    Math.random = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  if (sc.arrives) {
    // Filmed from its first frame: the clock is stopped before the page loads, so the buddy mounts and waits.
    await page.clock.pauseAt(new Date('2026-01-01T00:10:00Z'));
    await page.goto(`${base}${surface.url}`);
    await page.waitForSelector(surface.selector);
    await page.addStyleTag({ content: ISOLATE });
    // One frame for the page to lay itself out (the lab sizes its stage then); the film starts on the next.
    await page.clock.runFor(FRAME);
  } else {
    await page.goto(`${base}${surface.url}`);
    await page.waitForSelector(surface.selector);
    await page.addStyleTag({ content: ISOLATE });
    await page.clock.runFor(3000);
    // Stop real time: from here the clock moves only when told to, a frame at a time.
    await page.clock.pauseAt(new Date('2026-01-01T00:10:00Z'));
    await page.clock.runFor(500);
    await surface.setMood(page, sc.start);
    await page.clock.runFor(6000);
  }
  const clip = await clipOf(page, surface.selector, surface.pad);

  // Every frame is filmed around the moments that matter (an action, the sheet being recut); between them one in six.
  const shots = shotsOf(sc.name);
  const moments = [...(sc.arrives ? [0] : []), ...sc.actions.map(([t]) => t), ...shots.flatMap((s, i) => (i && s.current !== shots[i - 1]!.current ? [s.t] : []))];
  const dense = (t: number) => moments.some((m) => t >= m - 0.3 && t <= m + 0.45);

  const dir = join(out, 'product', `${surface.name}-${sc.name}`);
  mkdirSync(dir, { recursive: true });
  const queue = [...sc.actions];
  // A row keeps its numbers and its PNG, not the decoded picture: a film is hundreds of frames, and only the last
  // one is needed to measure the next against.
  type Row = { i: number; t: number; dense: boolean; subVisible: number; changed: number; sum: number; area: number; m: Omit<Measured, 'image'> };
  const rows: Row[] = [];
  let prev: { i: number; image: Image } | null = null;
  const frames = Math.round((sc.seconds * 1000) / FRAME);
  for (let i = 0; i <= frames; i++) {
    const t = (i * FRAME) / 1000;
    while (queue.length && queue[0]![0] <= t + 1e-9) await surface.setMood(page, queue.shift()![1]);
    if (i) await page.clock.runFor(FRAME);
    if (!dense(t) && i % 6) continue;
    const m = await measure(page, surface.selector, clip);
    // A change is only comparable with its neighbours' when both frames are one tick apart.
    const d = prev && prev.i === i - 1 ? diff(prev.image, m.image) : { subVisible: -1, changed: -1, sum: -1 };
    const { image, ...kept } = m;
    const row: Row = { i, t, dense: dense(t), subVisible: d.subVisible, changed: d.changed, sum: d.sum, area: image.width * image.height, m: kept };
    rows.push(row);
    if (row.dense) writeFileSync(join(dir, `${name4(i)}.png`), m.png);
    prev = { i, image };
  }
  await page.context().close();

  writeFileSync(
    join(out, 'product', `${surface.name}-${sc.name}.csv`),
    'frame,seconds,subVisible,changed,sum,facePx,padAlpha,padPx,slots,off\n' +
      rows.map((r) => `${r.i},${r.t.toFixed(3)},${r.subVisible},${r.changed},${r.sum},${r.m.facePx},${r.m.padAlpha.toFixed(3)},${r.m.padPx},${r.m.probe.slots},${r.m.probe.off.toFixed(2)}`).join('\n') +
      '\n',
  );

  const at = (r: Row) => `${r.t.toFixed(3)} s`;
  // The face is painted while a sculpture's panels are off the flat square.
  const faced = rows.filter((r) => sculpture(r.m.probe) && r.m.probe.off > OFF && r.m.facePx > 2);
  check('face-on-fold', subject, faced.map((r) => `${at(r)}: ${r.m.facePx} px of face`));
  // The pad is painted part-faded.
  const ghost = rows.filter((r) => r.m.padAlpha > 0.06 && r.m.padAlpha < 0.94);
  check('pad-ghost', subject, ghost.map((r) => `${at(r)}: pad at ${Math.round(r.m.padAlpha * 100)}%`));

  // The sheet is recut where the panel count changes. A pop: that frame changes far more than the one before it and
  // the one after (a fold's own first or last frame is of a piece with its neighbours).
  const pops: string[] = [];
  const cuts: number[] = [];
  for (const [k, r] of rows.entries()) {
    const [a, b] = [rows[k - 1], rows[k + 1]];
    if (!a || a.i !== r.i - 1 || a.m.probe.slots === r.m.probe.slots) continue;
    cuts.push(k);
    const around = Math.max(a.sum, b && b.i === r.i + 1 ? b.sum : 0, 0);
    const floor = 0.004 * 255 * r.area;
    if (r.sum > floor && r.sum > 2.5 * around) pops.push(`${at(r)} (${a.m.probe.slots} to ${r.m.probe.slots} panels): changes ${r.changed} px, x${(r.sum / (around || 1)).toFixed(1)} its neighbours`);
  }
  check('handoff-pop', subject, pops);

  // A sculpture lying flat for more than a tenth of a second: a blank square held on screen. (The note passes flat and
  // blank as it turns over to be folded, and is within `OFF` of square for a few frames as it does.)
  const rests: string[] = [];
  let run = 0;
  for (const r of rows) {
    run = r.dense && sculpture(r.m.probe) && r.m.probe.off <= OFF ? run + 1 : 0;
    if (run === REST) rests.push(`${at(r)}: flat and blank for ${REST} frames`);
  }
  check('blank-rest', subject, rests);

  // A contact sheet round each recut, for the eye.
  for (const [n, k] of cuts.entries()) {
    const window = rows.slice(Math.max(0, k - 12), k + 12).filter((r) => r.dense);
    await sheet(browser, join(out, 'strips', `product-${surface.name}-${sc.name}-${n + 1}.png`), window.map((r) => ({ label: `${r.t.toFixed(3)}s ${r.m.probe.slots}p${r.m.facePx ? ` face ${r.m.facePx}` : ''}${r.m.padAlpha ? ` pad ${Math.round(r.m.padAlpha * 100)}%` : ''}`, png: r.m.png })));
  }
  say(`  product ${subject}: ${rows.length} frames, face on fold ${faced.length}, pad ghost ${ghost.length}, pops ${pops.length}, blank rests ${rests.length}`);
}

// --- Moods -----------------------------------------------------------------------------------------------------------

async function moods(browser: Browser, base: string) {
  const dir = join(out, 'stills');
  mkdirSync(dir, { recursive: true });
  for (const scheme of ['light', 'dark'] as const) {
    const { page } = await open(browser, { dpr: 2, colorScheme: scheme });
    for (const mood of MOODS) {
      await page.goto(`${base}/buddy-lab?motion=still&mood=${mood}`);
      await page.waitForSelector(STAGE);
      await page.waitForTimeout(250);
      await page.screenshot({ path: join(dir, `mood-${mood}-${scheme}.png`), clip: await clipOf(page, STAGE, 0.18) });
    }
    await page.context().close();
  }
  // The models the sweep covers, folded, and the corner sizes at three device pixels each.
  const { page } = await open(browser, { dpr: 2 });
  for (const model of MODELS) {
    await page.goto(`${base}/buddy-lab?motion=still&pose=${model}&fold=1`);
    await page.waitForSelector(STAGE);
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(dir, `model-${model}-folded.png`), clip: await clipOf(page, STAGE, 0.18) });
  }
  await page.context().close();
  const sizes = await open(browser, { dpr: 3, width: 1100, height: 520 });
  let first = true;
  for (const mood of MOODS) {
    await sizes.page.goto(`${base}/buddy-lab?motion=still&mood=${mood}`);
    await sizes.page.waitForSelector('.lab');
    if (first) await sizes.page.getByRole('tab', { name: 'Sizes', exact: true }).click();
    first = false;
    await sizes.page.waitForSelector('.lab-sizes');
    await sizes.page.waitForTimeout(250);
    for (const colorScheme of ['light', 'dark'] as const) {
      await sizes.page.emulateMedia({ colorScheme });
      await sizes.page.locator('.lab-sizes').screenshot({ path: join(dir, `sizes-${mood}${colorScheme === 'dark' ? '-dark' : ''}.png`) });
    }
  }
  await sizes.page.context().close();
  say(`  moods: ${MOODS.length} moods light and dark, ${MODELS.length} models folded, ${MOODS.length} size strips`);
}

// --- The extension ---------------------------------------------------------------------------------------------------

/**
 * How often a path's `d` differs from the frame before, over `frames` of the browser's animation frames. Counted in
 * frames, not milliseconds: headless Chromium now and then draws none for a second, and nothing can move in that time.
 * Gives up after ten seconds with what it has.
 */
const pathMoves = (path: Locator, frames: number) =>
  path.evaluate((el, frames) => new Promise<{ moves: number; seen: number }>((done) => {
    let [moves, seen, last] = [0, -1, el.getAttribute('d')];
    const timer = setTimeout(() => done({ moves, seen }), 10_000);
    const look = () => {
      const d = el.getAttribute('d');
      // The first frame is only where the count starts.
      if (++seen && d !== last) moves++;
      last = d;
      if (seen < frames) requestAnimationFrame(look);
      else (clearTimeout(timer), done({ moves, seen }));
    };
    requestAnimationFrame(look);
  }), frames);

async function ext(base: string) {
  const dir = [join(root, '.output/chrome-mv3-test'), join(root, '.output/chrome-mv3')].find((d) => existsSync(join(d, 'manifest.json')));
  if (!dir || /^https:/.test(base)) {
    say(`  ext: skipped (${dir ? 'the extension is only filmed on the local site' : 'no build in .output; run pnpm build'})`);
    return;
  }
  const profile = mkdtempSync(join(tmpdir(), 'gf-buddy-sweep-'));
  // Extensions need the full browser and its new headless mode, which Playwright only reaches this way: no window opens.
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: findBrowser(true),
    headless: false,
    args: ['--headless=new', `--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--no-first-run'],
    viewport: { width: 1100, height: 800 },
    deviceScaleFactor: 3,
  });
  try {
    if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker', { timeout: 15_000 });
    const page = await ctx.newPage();
    await page.goto(`${base}/try`);
    const field = page.locator('#mail-body');
    await field.click();
    const buddy = page.locator('grammarfree-ui .corner svg.gf-buddy');
    await field.fill('The meeting is on Monday.');
    await buddy.waitFor();
    await buddy.evaluate(svg => {
      const record = () => {
        const seen = new Set((svg.getAttribute('data-sweep-moods') ?? '').split(' '));
        seen.add(svg.getAttribute('data-mood') ?? '');
        svg.setAttribute('data-sweep-moods', [...seen].join(' ').trim());
      };
      record();
      new MutationObserver(record).observe(svg, { attributes: true, attributeFilter: ['data-mood'] });
    });
    await page.waitForTimeout(950);
    // On a busy computer the first check may still be running.
    await page.locator('grammarfree-ui .corner svg[data-mood="clear"]').waitFor({ timeout: 10_000 }).catch(() => {});
    const idle = await buddy.getAttribute('data-mood');
    const idlePaper = await pathMoves(buddy.locator('[data-part="p0"]'), 12);
    const moved = `mood ${idle}, paper moved in ${idlePaper.moves} of ${idlePaper.seen} frames`;
    // One move may be the last of something else settling.
    check('corner-idle', 'extension on /try', idle === 'clear' && idlePaper.moves >= 2 ? [] : [`clear paper did not breathe (${moved})`], moved);
    await page.keyboard.press('Control+A');
    await page.keyboard.type('I has a apple and their going to the stoer tomorow.', { delay: 5 });
    await buddy.waitFor({ timeout: 15_000 });
    const out2 = join(out, 'ext');
    mkdirSync(out2, { recursive: true });
    const items: { label: string; png: Buffer }[] = [];
    const began = Date.now();
    let prev: Image | null = null;
    let most = 0;
    for (let i = 0; i < 40; i++) {
      const png = await page.screenshot({ clip: await clipOf(page, 'grammarfree-ui .corner svg.gf-buddy', 0.6) });
      const image = decode(png);
      if (prev) most = Math.max(most, diff(prev, image).changed);
      prev = image;
      items.push({ label: `${((Date.now() - began) / 1000).toFixed(2)}s ${await buddy.getAttribute('data-mood')}`, png });
      await page.waitForTimeout(60);
    }
    await sheet(await chromium.launch({ executablePath: findBrowser(), headless: true }).then((b) => (closers.push(() => b.close()), b)), join(out2, 'corner-typing.png'), items, { cols: 10, cell: 120 });
    await page.screenshot({ path: join(out2, 'try.png') });
    const seen = (await buddy.getAttribute('data-sweep-moods'))?.split(' ') ?? [];
    check('corner-checking', 'extension on /try', seen.includes('checking') ? [] : ['checking mood was not observed']);
    check('corner-mistake', 'extension on /try', seen.includes('surprised') ? [] : ['mistake mood was not observed']);
    const size = await buddy.boundingBox();
    check('ext-corner', 'extension on /try', size && size.width >= 16 ? [] : ['the corner buddy did not appear'], `corner buddy at ${size?.width} px, ${items.length} frames filmed, most change between two ${most} px`);
    // The offline phrasing check supplies an engagement idea even without a provider.
    await field.fill('It is worth noting that the meeting is on Monday. We delve into maps.');
    await page.locator('grammarfree-ui .corner svg[data-mood="curious"]').waitFor();
    await page.waitForTimeout(650);
    const badge = await page.locator('grammarfree-ui .corner .tag').boundingBox();
    const paper = await buddy.boundingBox();
    // The count is pinned to the paper's top-right corner, as on the site's demo: over the corner, not beside it.
    const pinned = badge && paper && badge.y < paper.y && badge.x + badge.width > paper.x + paper.width && badge.x < paper.x + paper.width && badge.y + badge.height > paper.y;
    check('ideas-badge', 'extension on /try', pinned ? [] : ['count is not pinned to the top-right corner'], 'offline Ideas mood with count');
    await page.screenshot({ path: join(out2, 'ideas-badge.png'), clip: await clipOf(page, 'grammarfree-ui .corner svg.gf-buddy', 1.4) });
    say(`  ext: filmed the corner buddy at ${size?.width} px (${relative(root, dir)})`);
  } finally {
    await ctx.close();
    rmSync(profile, { recursive: true, force: true });
  }
}
const closers: (() => Promise<unknown>)[] = [];

// --- Compare ---------------------------------------------------------------------------------------------------------

function pngsUnder(dir: string, under = ''): string[] {
  if (!existsSync(join(dir, under))) return [];
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pngsUnder(dir, join(under, e.name)) : e.name.endsWith('.png') ? [join(under, e.name)] : []));
}

/** Pictures one above the other at their own size, each under a label. */
async function stack(browser: Browser, file: string, items: { label: string; png: Buffer }[]) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 600 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(
    `<style>body{margin:8px;font:12px/1.4 ui-monospace,monospace;background:#fff;color:#111}img{display:block;max-width:100%;margin:2px 0 14px}</style>` +
      items.map((it) => `<div>${it.label}</div><img src="data:image/png;base64,${it.png.toString('base64')}">`).join(''),
  );
  mkdirSync(dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: true });
  await ctx.close();
}

/**
 * Two kept runs against each other. Stills and scrub positions are the same picture in both, so they are compared
 * pixel by pixel. A film is not: a change to a hand-off moves its frames in time, so films are compared by what was
 * checked on them and by their contact sheets, laid one above the other.
 */
async function compare(a: string, b: string) {
  const [dirA, dirB] = [join(outRoot, a), join(outRoot, b)];
  for (const d of [dirA, dirB]) if (!existsSync(d)) throw new Error(`no run at ${d}`);
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  closers.push(() => browser.close());
  const dir = join(dirB, `compare-with-${a}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  const pictures = (d: string) => [...pngsUnder(d, 'stills'), ...pngsUnder(d, 'scrub')];
  const [inA, inB] = [pictures(dirA), pictures(dirB)];
  const files = inA.filter((f) => inB.includes(f)).sort();
  const lone = [...inA.filter((f) => !inB.includes(f)).map((f) => `${f} (only in ${a})`), ...inB.filter((f) => !inA.includes(f)).map((f) => `${f} (only in ${b})`)];
  const rows: { file: string; subVisible: number; changed: number; big: number; share: number }[] = [];
  const sheets = new Map<string, { label: string; png: Buffer }[]>();
  for (const file of files) {
    const [pa, pb] = [readFileSync(join(dirA, file)), readFileSync(join(dirB, file))];
    const [ia, ib] = [decode(pa), decode(pb)];
    const d = diff(ia, ib);
    rows.push({ file, subVisible: d.subVisible, changed: d.changed, big: d.big, share: d.changed / (ia.width * ia.height) });
    const group = file.startsWith('stills') ? 'stills' : `scrub-${file.split('/')[1]}`;
    const items = sheets.get(group) ?? sheets.set(group, []).get(group)!;
    const short = file.replace(/^(stills|scrub)\//, '').replace('.png', '');
    items.push({ label: `${a}: ${short}`, png: pa }, { label: `${b}: ${d.changed} px differ`, png: pb });
  }
  for (const [group, items] of sheets) await sheet(browser, join(dir, `${group}.png`), items, { cols: 8, cell: 200 });

  // The films: each hand-off's contact sheet from both runs, one above the other.
  const [stripsA, stripsB] = [pngsUnder(dirA, 'strips'), pngsUnder(dirB, 'strips')];
  const strips = stripsA.filter((f) => stripsB.includes(f)).sort();
  for (const f of strips) await stack(browser, join(dir, f), [{ label: `${a}: ${f}`, png: readFileSync(join(dirA, f)) }, { label: `${b}: ${f}`, png: readFileSync(join(dirB, f)) }]);
  lone.push(...stripsA.filter((f) => !stripsB.includes(f)).map((f) => `${f} (only in ${a})`), ...stripsB.filter((f) => !stripsA.includes(f)).map((f) => `${f} (only in ${b})`));

  // And every check both runs made, side by side.
  type Reported = { id: string; subject: string; ok: boolean; detail: string };
  const reported = (d: string): Reported[] => (existsSync(join(d, 'report.json')) ? (JSON.parse(readFileSync(join(d, 'report.json'), 'utf8')) as { checks: Reported[] }).checks : []);
  const [checksA, checksB] = [reported(dirA), reported(dirB)];
  const result = (c: Reported | undefined) => (c ? (c.ok ? 'pass' : `fail: ${c.detail}`) : 'not run');
  const keys = [...new Set([...checksA, ...checksB].map((c) => `${c.id}\t${c.subject}`))];
  const verdicts = keys.map((key) => {
    const [id, subject] = key.split('\t') as [string, string];
    const of = (list: Reported[]) => list.find((c) => c.id === id && c.subject === subject);
    return { id, subject, a: of(checksA), b: of(checksB) };
  });
  const turned = verdicts.filter((v) => v.a && v.b && v.a.ok !== v.b.ok);

  const same = rows.filter((r) => r.changed === 0).length;
  writeFileSync(
    join(dir, 'compare.md'),
    [
      `# Buddy sweep: ${a} against ${b}`,
      '',
      `## Checks (${verdicts.length}; ${turned.filter((v) => v.b!.ok).length} now pass, ${turned.filter((v) => !v.b!.ok).length} now fail)`,
      '',
      `| Check | Subject | ${a} | ${b} |`,
      '|---|---|---|---|',
      ...verdicts.map((v) => `| ${v.id} | ${v.subject} | ${result(v.a)} | ${result(v.b)} |`),
      '',
      `## Films`,
      '',
      strips.length ? `${strips.length} hand-off sheets from both runs are laid one above the other under \`strips/\`. Frames of a film are not compared by number: a change to a hand-off moves them in time.` : 'Neither run has a film in common.',
      '',
      `## Stills and scrub positions (${rows.length} in both runs: ${same} identical, ${rows.length - same} differ)`,
      '',
      '"Changed" counts pixels that differ by more than 8 of 255 in some channel; "big" by more than 60.',
      '',
      '| Picture | Sub-visible px | Changed px | Big px | Share |',
      '|---|---:|---:|---:|---:|',
      ...rows.map((r) => `| ${r.file} | ${r.subVisible} | ${r.changed} | ${r.big} | ${(r.share * 100).toFixed(2)}% |`),
      '',
      ...(lone.length ? ['## In one run only', '', ...lone.map((f) => `- ${f}`), ''] : []),
    ].join('\n'),
  );
  say(`${verdicts.length} checks in the two runs: ${turned.filter((v) => v.b!.ok).length} now pass, ${turned.filter((v) => !v.b!.ok).length} now fail. ${strips.length} film sheets paired.`);
  say(`${rows.length} stills and scrub positions compared: ${same} identical, ${rows.length - same} differ. ${relative(root, join(dir, 'compare.md'))}`);
  for (const v of turned) say(`  ${v.b!.ok ? 'now passes' : 'NOW FAILS'}: ${v.id} (${v.subject})`);
  for (const r of rows.filter((q) => q.changed).sort((p, q) => q.changed - p.changed).slice(0, 12)) say(`  ${r.file}: ${r.changed} px (${(r.share * 100).toFixed(2)}%)`);
  if (lone.length) say(`  ${lone.length} pictures are in one run only (listed in compare.md)`);
  // Nothing in common is not a comparison.
  if (!rows.length && !strips.length && !verdicts.some((v) => v.a && v.b)) {
    say('the two runs have nothing in common to compare');
    process.exitCode = 1;
  }
}

// --- Main ------------------------------------------------------------------------------------------------------------

async function main() {
  const cmp = argv.indexOf('--compare');
  if (cmp >= 0) return compare(argv[cmp + 1]!, argv[cmp + 2]!);

  const base = await serve();
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const exe = findBrowser();
  say(`sweeping ${base} with ${relative(homedir(), exe)} into ${relative(root, out)}`);
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  closers.push(() => browser.close());
  if (only.includes('scrub')) await scrub(browser, base);
  if (only.includes('product')) await product(browser, base);
  if (only.includes('moods')) await moods(browser, base);
  if (only.includes('ext')) await ext(base);

  const strict = flag('strict');
  const knownOf = (c: Check) => KNOWN[`${c.id}:${c.subject}`] ?? KNOWN[c.id];
  // A known failure that names its subject is stale as soon as that check runs and passes. One that stands for a
  // check as a whole is stale only when no subject fails it, which a run of everything alone can tell.
  const whole = !['only', 'models', 'scenarios', 'step', 'base'].some((name) => value(name) !== undefined);
  const stale = Object.keys(KNOWN).filter((key) => {
    const mine = checks.filter((c) => c.id === key || `${c.id}:${c.subject}` === key);
    return mine.length > 0 && mine.every((c) => c.ok) && (key.includes(':') || whole);
  });
  const failed = checks.filter((c) => !c.ok && (strict || !knownOf(c)));
  const lines = checks.map((c) => `| ${c.id} | ${c.subject} | ${c.ok ? 'pass' : knownOf(c) ? `known failure (${knownOf(c)})` : 'FAIL'} | ${c.detail} |`);
  writeFileSync(
    join(out, 'report.md'),
    [`# Buddy sweep: ${label}`, '', `Site: ${base}. Browser: ${relative(homedir(), exe)}. Parts: ${only.join(', ')}.`, '', `Sub-visible pixel differences across all comparisons (1–2 channel levels): ${subVisibleTotal}.`, '', '| Check | Subject | Result | Detail |', '|---|---|---|---|', ...lines, ''].join('\n'),
  );
  writeFileSync(join(out, 'report.json'), JSON.stringify({ label, base, parts: only, checks: checks.map((c) => ({ ...c, known: knownOf(c) ?? null })), stale }, null, 2));

  const known = checks.filter((c) => !c.ok && knownOf(c));
  say(`\n${checks.filter((c) => c.ok).length} checks pass, ${known.length} known failures, ${failed.length} unexpected failures. ${relative(root, join(out, 'report.md'))}`);
  for (const c of failed) say(`  FAIL ${c.id} (${c.subject}): ${c.detail}`);
  for (const key of stale) say(`  STALE ${key} is listed in KNOWN (${KNOWN[key]}) and passes everywhere: remove it`);
  if (failed.length || stale.length) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    process.stderr.write(`buddy:sweep failed: ${e instanceof Error ? e.stack : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const close of closers) await close().catch(() => {});
    server?.kill();
  });
