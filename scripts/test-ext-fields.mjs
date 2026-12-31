// The kinds of field `pnpm test:ext` tries after /try. Each page is served in place by the browser
// (page.route), so nothing here needs the network.

const TYPO = 'I recieve teh package today.';
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

// Stands in for CKEditor 5: it edits its own text on `beforeinput` and puts back any other DOM change.
const CKEDITOR = `<!doctype html><div class="ck-editor__editable" contenteditable style="width:600px;min-height:120px;font:16px sans-serif"><p>${TYPO}</p></div>
<script>
const el = document.querySelector('div');
let text = ${JSON.stringify(TYPO)};
const undo = [];
const watch = new MutationObserver(() => draw(text.length));
function draw(caret) {
  watch.disconnect();
  el.innerHTML = '<p></p>';
  el.firstChild.textContent = text;
  if (text) getSelection().collapse(el.firstChild.firstChild, caret);
  watch.observe(el, { childList: true, characterData: true, subtree: true });
}
el.addEventListener('beforeinput', (e) => {
  e.preventDefault();
  if (e.inputType !== 'insertText') return;
  const r = e.getTargetRanges()[0];
  undo.push(text);
  text = text.slice(0, r.startOffset) + e.data + text.slice(r.endOffset);
  draw(r.startOffset + e.data.length);
});
el.addEventListener('keydown', (e) => {
  if (e.key !== 'z' || !(e.metaKey || e.ctrlKey) || !undo.length) return;
  e.preventDefault();
  text = undo.pop();
  draw(text.length);
});
draw(text.length);
</script>`;

const PAGES = {
  ckeditor: CKEDITOR,
  frame: '<!doctype html><iframe src="/__fields/inner" style="width:600px;height:0;border:0"></iframe>',
  inner: '<!doctype html><textarea style="width:500px;height:120px"></textarea>',
  search: `<!doctype html><input type="search" value="${TYPO}" style="width:500px;font-size:16px">`,
  text: '<!doctype html><textarea style="width:600px;height:160px;font-size:16px"></textarea>',
};

export async function testFields({ context, worker, base, record, log }) {
  const open = async (name) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => record('pageerror', page.url(), e.message, e.stack));
    page.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
    await page.route('**/__fields/*', (route) => route.fulfill({ contentType: 'text/html', body: PAGES[new URL(route.request().url()).pathname.split('/').pop()] }));
    await page.goto(`${base}/__fields/${name}`);
    return page;
  };
  const marksIn = (frame) => frame.locator('grammarfree-ui .mark');
  const underlined = (frame, what) => marksIn(frame).first().waitFor({ state: 'attached', timeout: 15000 })
    .catch(() => { throw new Error(`no underline appeared in ${what}`); });

  const ckeditor = async () => {
    const page = await open('ckeditor');
    const field = page.locator('.ck-editor__editable');
    await field.click();
    await underlined(page, 'the CKEditor stand-in');
    const box = await marksIn(page).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y - 6);
    await page.locator('grammarfree-ui .card .accept').click({ timeout: 5000 });
    await page.waitForTimeout(500);
    const after = (await field.innerText()).trim();
    if (after !== TYPO.replace('recieve', 'receive')) throw new Error(`Accept did not stick in the CKEditor stand-in: ${JSON.stringify(after)}`);
    await field.press(undoKey);
    const undone = (await field.innerText()).trim();
    if (undone !== TYPO) throw new Error(`undo in the CKEditor stand-in gave ${JSON.stringify(undone)}`);
    log('a fix sticks in a CKEditor field and undoes');
    await page.close();
  };

  const growingFrame = async () => {
    const page = await open('frame');
    const frame = page.frames()[1];
    await page.waitForTimeout(500);
    await page.locator('iframe').evaluate((el) => { el.style.height = '200px'; });
    await frame.locator('textarea').click();
    await frame.locator('textarea').pressSequentially(TYPO, { delay: 10 });
    await underlined(frame, 'a frame that loaded with no height and grew');
    log('a frame that grows after loading is checked');
    await page.close();
  };

  const searchBox = async () => {
    const page = await open('search');
    await page.locator('input').click();
    await page.waitForTimeout(800);
    if (await marksIn(page).count()) throw new Error('a search box was checked without being asked');
    // What the right-click menu sends; the menu itself is not reachable from a script.
    await worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      await chrome.tabs.sendMessage(tab.id, { type: 'gf:check-on-demand' });
    }, page.url());
    await underlined(page, 'a search box checked from the right-click menu');
    log('a search box is checked on demand, and only then');
    await page.close();
  };

  const otherLanguage = async () => {
    const page = await open('text');
    const field = page.locator('textarea');
    await field.click();
    await field.fill(`Hola María, te escribo para confirmar la reunión del jueves por la tarde.\n${TYPO}`);
    await underlined(page, 'the English half of a mixed text');
    await page.waitForTimeout(300);
    const mixed = await marksIn(page).count();
    if (mixed !== 2) throw new Error(`Spanish followed by an English line with two typos gave ${mixed} underlines, not 2`);
    await field.fill('Hola María, te escribo para confirmar la reunión del jueves por la tarde.\nHasta pronto');
    await page.waitForFunction(() => document.querySelector('textarea').getAttribute('spellcheck') !== 'false', undefined, { timeout: 5000 })
      .catch(() => { throw new Error("Chrome's own spellcheck stayed off for a Spanish text"); });
    const spanish = await marksIn(page).count();
    if (spanish) throw new Error(`a Spanish text gave ${spanish} underlines`);
    log('Spanish is left alone; English next to it is still checked');
    await page.close();
  };

  // One at a time: a page in the background does not draw.
  for (const test of [ckeditor, growingFrame, searchBox, otherLanguage]) await test();
}
