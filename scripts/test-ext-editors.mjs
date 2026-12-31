// Real editors in `pnpm test:ext`: type a misspelling, wait for its underline, accept the fix, check the
// editor's own model as well as the page, then undo with the keyboard and check both again.
// The fixtures in tests/fixtures/editors use the real libraries. They are bundled in memory and served by
// page.route, so nothing of them is written to .output and nothing needs the network.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../tests/fixtures/editors', import.meta.url));
const TYPO = 'I recieve the package today.';
const FIXED = TYPO.replace('recieve', 'receive');
// Slate redraws after grammarfree's event returns, so it also gets the edits that have to wait for one another:
// typing on after Accept, and Fix all and History over two paragraphs (two edits each way).
const SLIPS = ['I recieve teh package.', 'I definately beleive it.'];
const UNSLIPPED = ['I receive the package.', 'I definitely believe it.'];
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

const found = ({ model, page }) => `the editor's model has ${JSON.stringify(model)} and the page ${JSON.stringify(page)}`;

/** Editor -> where its editable element is. */
const EDITORS = {
  contenteditable: '#editor',
  prosemirror: '#editor .ProseMirror',
  lexical: '#editor',
  slate: '#editor [data-slate-editor]',
  quill: '#editor .ql-editor',
  ckeditor: '.ck-editor__editable',
};

/**
 * Bugs in grammarfree these editors show, not fixed yet: the exact failure each gives, and its issue. Any other
 * failure still fails the run, and so does a pass, so the fix takes the editor off this list in the same change.
 */
const KNOWN = {};

async function bundle(names) {
  const { output } = await build({
    root,
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      target: 'esnext',
      modulePreload: false,
      rolldownOptions: { input: Object.fromEntries(names.map((n) => [n, `${root}/${n}.js`])), output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' } },
    },
  });
  return new Map(output.filter((f) => f.type === 'chunk').map((f) => [f.fileName, f.code]));
}

const pageFor = (name) => `<!doctype html><html lang="en"><title>${name}</title>
<style>body { font: 16px sans-serif } #editor { width: 600px; min-height: 120px }</style>
<div id="editor"></div><script type="module" src="/__editors/${name}.js"></script>`;

export async function testEditors({ context, base, record, log, names = Object.keys(EDITORS) }) {
  const started = Date.now();
  const files = await bundle(names);

  const editorOn = (name, page) => {
    const field = page.locator(EDITORS[name]);
    const expectText = async (want, when) => {
      const read = async () => ({ model: await page.evaluate(() => window.modelText()), page: (await field.innerText()).replace(/\n+$/, '') });
      let got;
      for (const end = Date.now() + 3000; Date.now() < end; await page.waitForTimeout(50)) {
        got = await read();
        if (got.model === want && got.page === want) break;
      }
      // Editors that put back a change they did not make do it a moment later.
      await page.waitForTimeout(300);
      got = await read();
      if (got.model !== want || got.page !== want) throw new Error(`${name}: ${when}, ${found(got)}, not ${JSON.stringify(want)}`);
    };

    const mark = page.locator('grammarfree-ui .mark');
    const underlined = async () => {
      await mark.first().waitFor({ state: 'attached', timeout: 15000 })
        .catch(() => { throw new Error(`${name}: no underline appeared`); });
      // A person reads the card first. Editors join edits made within a second of each other into one undo step.
      await page.waitForTimeout(1100);
    };
    const type = async (...lines) => {
      await page.waitForFunction(() => window.modelText).catch(() => { throw new Error(`${name}: the editor never started`); });
      await field.click();
      for (const [i, line] of lines.entries()) {
        if (i) await field.press('Enter');
        await field.pressSequentially(line, { delay: 10 });
      }
      await expectText(lines.join('\n'), 'after typing');
      await underlined();
    };
    const accept = async () => {
      const box = await mark.first().boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y - 6);
      await page.locator('grammarfree-ui .card .accept').click({ timeout: 5000 })
        .catch(() => { throw new Error(`${name}: clicking the underlined word opened no card with Accept`); });
      await expectText(FIXED, 'after Accept');
    };
    return { field, expectText, type, accept, underlined };
  };

  const tryEditor = async (name, page) => {
    const { expectText, type, accept } = editorOn(name, page);
    await type(TYPO);
    await accept();
    await page.keyboard.press(undoKey);
    await expectText(TYPO, 'after undo');
  };

  const typeOn = async (name, page) => {
    const { expectText, type, accept } = editorOn(name, page);
    await type(TYPO);
    await accept();
    // The caret is left after the fixed word.
    await page.keyboard.type('X');
    await expectText(FIXED.replace('receive', 'receiveX'), 'typing after Accept');
  };

  const fixAll = async (name, page) => {
    const { expectText, type, underlined } = editorOn(name, page);
    await type(...SLIPS);
    await page.locator('grammarfree-ui .buddy-btn').click();
    const button = page.locator('grammarfree-ui .fix-all button');
    await button.click({ timeout: 5000 });
    await expectText(UNSLIPPED.join('\n'), 'after Fix all');
    await underlined().catch(() => {}); // Nothing is left to mark; this only lets the edits settle.
    await page.locator('grammarfree-ui .done summary').click();
    const undo = page.locator('grammarfree-ui .history .h-act button');
    // Each paragraph went in as one edit, logged fix by fix; newest first takes them all back.
    for (let left = await undo.count(); left; left--) {
      await undo.first().click();
      await page.waitForTimeout(200);
    }
    await expectText(SLIPS.join('\n'), 'after undoing each fix from History');
  };

  /** Editor -> what else it is put through, each on a fresh page. */
  const MORE = { slate: [typeOn, fixAll] };

  // One at a time: a page in the background does not draw.
  const run = async (name, steps) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => record('pageerror', page.url(), e.message, e.stack));
    page.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
    await page.route('**/__editors/*', (route) => {
      const file = new URL(route.request().url()).pathname.split('/').pop();
      const code = files.get(file);
      return route.fulfill(code ? { contentType: 'text/javascript', body: code } : { contentType: 'text/html', body: pageFor(file) });
    });
    await page.goto(`${base}/__editors/${name}`);
    const failure = await steps(name, page).then(() => null, (e) => e);
    await page.close();
    return failure;
  };

  for (const name of names) {
    let failure = null;
    for (const steps of [tryEditor, ...(MORE[name] ?? [])]) failure ??= await run(name, steps);
    const known = KNOWN[name];
    if (known && !failure) throw new Error(`${name} works now: take it off KNOWN in scripts/test-ext-editors.mjs (${known.issue})`);
    if (failure && !(known && failure.message.includes(known.failure))) throw failure;
    if (failure) {
      log(`${name}: expected failure (${known.issue}): ${failure.message}`);
      continue;
    }
    log(`${name}: a fix reaches the editor's model and undoes`);
  }
  log(`real editors took ${((Date.now() - started) / 1000).toFixed(1)}s`);
}
