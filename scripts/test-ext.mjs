// `pnpm test:ext`: load the unpacked test build in a throwaway Chrome profile, open /try on the
// local site, type misspellings, wait for Harper's underlines, accept one suggestion and undo it,
// try the harder kinds of field (test-ext-fields.mjs), check with a stand-in AI server (test-ext-ai.mjs), and fail on any extension or content-script runtime error.
// It never touches the user's Chrome profile. No AI provider key is needed.
//
// Env: GF_EXT_SKIP_BUILD=1 reuses .output/chrome-mv3-test; GF_EXT_SKIP_SITE_BUILD=1 reuses .output/site
// when it is built (CI builds it once for the self-test and this run); GF_EXT_HEADED=1 shows the window;
// GF_EXT_CHROMIUM=/path/to/binary picks the browser (default: Playwright Chromium, then Chrome for Testing;
// branded Google Chrome is never used); GF_EXT_DIR=<dir> tests another unpacked build (used by the self-test);
// GF_EXT_PORT picks the site's port (default: any free one).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testClosing } from './test-ext-closing.mjs';
import { chromium } from 'playwright-core';
import { testEditors } from './test-ext-editors.mjs';
import { testAi } from './test-ext-ai.mjs';
import { testFields, testRemembered } from './test-ext-fields.mjs';
import { testUpdated } from './test-ext-updated.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const extDir = resolve(process.env.GF_EXT_DIR ?? join(root, '.output/chrome-mv3-test'));
const siteDir = join(root, '.output/site');
const port = Number(process.env.GF_EXT_PORT ?? 0);
let base = '';
const errors = [];
let step = 'none';
const log = (m) => process.stdout.write(`test:ext ${(step = m)}\n`);

// Noise that is not grammarfree's: favicon/network misses and the browser's own messages.
const NOISE = [/favicon/i, /Failed to load resource/i, /ERR_BLOCKED_BY_CLIENT/i, /DevTools/i];
const record = (kind, where, text, stack) => {
  if (NOISE.some((re) => re.test(text))) return;
  errors.push({ kind, where, text, stack });
};

function fail(msg) {
  process.stderr.write(`\ntest:ext FAILED: ${msg}\n`);
  for (const e of errors) {
    process.stderr.write(`\n[${e.kind}] ${e.where}\n${e.text}\n${e.stack ? `${e.stack}\n` : ''}`);
  }
  process.exitCode = 1;
}

function run(cmd, args) {
  try {
    execFileSync(cmd, args, { cwd: root, stdio: 'pipe', encoding: 'utf8', timeout: 5 * 60_000 });
  } catch (e) {
    throw new Error(`${cmd} ${args.join(' ')} ${e.code === 'ETIMEDOUT' ? 'did not finish in 5 minutes' : 'failed'}:\n${e.stdout ?? ''}${e.stderr ?? ''}`);
  }
}

// Branded Google Chrome 137+ ignores --load-extension, so it is never used. Order: GF_EXT_CHROMIUM,
// Playwright's Chromium, then a Chrome for Testing build in .cache/browsers (@puppeteer/browsers).
function findBrowser() {
  const env = process.env.GF_EXT_CHROMIUM;
  if (env) {
    if (!existsSync(env)) throw new Error(`GF_EXT_CHROMIUM does not exist: ${env}`);
    return env;
  }
  const pw = chromium.executablePath();
  if (pw && existsSync(pw)) return pw;
  const cft = join(root, '.cache/browsers/chrome');
  if (existsSync(cft)) {
    const hit = execFileSync('find', [cft, '-type', 'f', '(', '-name', 'Google Chrome for Testing', '-o', '-name', 'chrome', ')', '-perm', '-111'], { encoding: 'utf8' }).split('\n').find(Boolean);
    if (hit) return hit;
  }
  throw new Error('no extension-capable browser found. Install one (the system Google Chrome cannot load unpacked extensions from the command line):\n  pnpm exec playwright-core install chromium\nor set GF_EXT_CHROMIUM to a Chromium / Chrome for Testing binary.');
}

let server;
let context;
let profile;
// Some browser calls wait for ever on a browser that stopped answering, closing it included.
const LIMIT_MIN = 10;
const limit = setTimeout(() => {
  fail(`not finished after ${LIMIT_MIN} minutes. The last step it logged: ${step}`);
  server?.kill();
  // Playwright kills its browser as this process exits, and this runs after that.
  process.on('exit', () => profile && rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
  process.exit();
}, LIMIT_MIN * 60_000);
try {
  if (!process.env.GF_EXT_DIR && !(process.env.GF_EXT_SKIP_BUILD && existsSync(extDir))) {
    log('building the test extension (pnpm build:test)');
    run('pnpm', ['build:test']);
  }
  if (!existsSync(join(extDir, 'manifest.json'))) throw new Error(`no manifest.json in ${extDir}`);

  if (process.env.GF_EXT_SKIP_SITE_BUILD && existsSync(join(siteDir, 'index.html'))) {
    log('serving the built site (.output/site)');
  } else {
    log('building and serving the site');
    run('pnpm', ['build:site']);
  }
  server = spawn(process.execPath, ['scripts/serve-site.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), SITE_DIR: siteDir }, stdio: ['ignore', 'pipe', 'inherit'] });
  let startTimer;
  base = await new Promise((ok, no) => {
    server.stdout.on('data', (d) => {
      const url = /GRAMMARFREE_SITE_URL=(\S+)/.exec(String(d))?.[1];
      if (url) ok(url);
    });
    server.on('exit', (c) => no(new Error(`site server exited (${c})${port ? `; is port ${port} in use? Change GF_EXT_PORT.` : ''}`)));
    startTimer = setTimeout(() => no(new Error('site server did not start in 15s')), 15000);
  }).finally(() => clearTimeout(startTimer));
  log(`site at ${base}`);

  profile = mkdtempSync(join(tmpdir(), 'gf-ext-'));
  const executablePath = findBrowser();
  const headed = !!process.env.GF_EXT_HEADED;
  // Chrome 137+ ignores --load-extension unless this feature is disabled; Chromium ignores the extra flag.
  context = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      ...(headed ? [] : ['--headless=new']),
    ],
  });

  const hookWorker = (w) => {
    w.on('console', (m) => m.type() === 'error' && record('worker console.error', w.url(), m.text()));
  };
  context.serviceWorkers().forEach(hookWorker);
  context.on('serviceworker', hookWorker);
  context.on('weberror', (e) => record('uncaught (worker/page)', '', e.error().message, e.error().stack));

  let worker = context.serviceWorkers()[0];
  worker ??= await context.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => undefined);
  if (!worker) throw new Error(`the extension service worker never started. Check that ${extDir} loads in Chrome (chrome://extensions) and that the browser honours --load-extension. Branded Google Chrome 137+ ignores it, so use Chromium or Chrome for Testing.`);
  log(`service worker up: ${worker.url()}`);

  const page = await context.newPage();
  page.on('pageerror', (e) => record('pageerror', page.url(), e.message, e.stack));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = m.location();
    record('console.error', `${loc.url}:${loc.lineNumber}`, m.text());
  });

  if (process.env.GF_EXT_SELFTEST) {
    await page.goto(`${base}/try`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    if (errors.length) fail('fixture crash detected (expected)');
    else fail('SELFTEST BROKEN: the crashing fixture was not detected');
    throw new Error('selftest done');
  }
  await page.goto(`${base}/try`, { waitUntil: 'load' });
  const field = page.locator('#mail-body');
  await field.click();
  await field.press('End');
  await field.pressSequentially(' This is a mispelled sentense with teh wrong words.', { delay: 15 });

  // The content script mounts its shadow-DOM host once a field is focused.
  await page.waitForSelector('grammarfree-ui', { state: 'attached', timeout: 10000 })
    .catch(() => { throw new Error('the content script never mounted <grammarfree-ui> on /try (it probably crashed or did not inject)'); });
  log('content script mounted');

  // Harper underlines show up as .mark elements inside the shadow root.
  const marks = page.locator('grammarfree-ui .mark');
  await marks.first().waitFor({ state: 'attached', timeout: 20000 })
    .catch(() => { throw new Error('no underline (.mark) appeared for the misspellings within 20s'); });
  log(`underlines: ${await marks.count()}`);

  // A card on screen keeps the worker up: a save clicked while it sleeps is lost if the page closes at once.
  await worker.evaluate(() => {
    globalThis.pings = 0;
    chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'stay-awake') globalThis.pings++; });
  });

  // Accept a suggestion from its card, then take it back with the editor's own undo: fixes are
  // typed in with insertText, so Ctrl+Z (⌘Z) must restore the words.
  const before = await field.inputValue();
  const card = page.locator('grammarfree-ui .card');
  const accept = card.locator('.accept');
  let opened = false;
  for (let i = 0, n = Math.min(await marks.count(), 6); i < n && !opened; i++) {
    const box = await marks.nth(i).boundingBox();
    if (!box) continue;
    // The underline sits just under its word; click the word itself.
    await page.mouse.click(box.x + box.width / 2, box.y - 6);
    opened = await accept.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
  }
  if (!opened) throw new Error('clicking an underlined word never opened a card with Accept');
  const label = await accept.getAttribute('aria-label');
  log(`card open: ${label}`);
  await page.waitForTimeout(500);
  if (!(await worker.evaluate(() => globalThis.pings))) throw new Error('opening a card did not reach the worker, so it may be asleep for the click that saves');
  await accept.click();
  const valueOf = () => document.querySelector('#mail-body').value;
  await page.waitForFunction((t) => document.querySelector('#mail-body').value !== t, before, { timeout: 5000 })
    .catch(() => { throw new Error(`Accept (${label}) did not change the text`); });
  const after = await field.inputValue();
  const replacement = /replace with (.+)$/.exec(label ?? '')?.[1];
  if (replacement && !after.includes(replacement)) throw new Error(`Accept (${label}) changed the text without inserting "${replacement}"`);
  log('suggestion applied');
  // Accepting is quiet: the change is the confirmation, and the editor's undo takes it back.
  await page.waitForTimeout(400);
  if (await page.locator('grammarfree-ui .pill').count()) throw new Error('Accept left a pill; accepting should leave no message');
  log('no pill after accept');
  await field.focus();
  await field.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await page.waitForFunction((t) => document.querySelector('#mail-body').value === t, before, { timeout: 5000 })
    .catch(async () => { throw new Error(`undo did not restore the text:\nbefore: ${JSON.stringify(before)}\napplied: ${JSON.stringify(after)}\nnow: ${JSON.stringify(await page.evaluate(valueOf))}`); });
  log('undo restored the text');

  await testFields({ context, worker, base, record, log });
  await testRemembered({ context, worker, base, record, log });
  await testAi({ context, worker, base, record, log });
  await testEditors({ context, base, record, log });

  await testClosing({ context, worker, base, record, log });
  await testUpdated({ context, worker, base, record, log });
  if (errors.length) fail(`${errors.length} runtime error(s) from the extension`);
  else log('OK: extension loaded, underlines drawn, a suggestion applied quietly and undone with the keyboard, harder fields and AI checks covered, no runtime errors');
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
} finally {
  await context?.close().catch(() => {});
  if (server && server.exitCode === null) {
    const stopped = new Promise((ok) => server.once('exit', ok));
    server.kill();
    await stopped;
  }
  if (profile) rmSync(profile, { recursive: true, force: true });
  clearTimeout(limit);
}
