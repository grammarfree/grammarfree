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

// A dismissal outlives a reload, for the same text on the same site; a rule turned off stays off
// until Settings turns it back on. Issue #29.
export async function testRemembered({ context, worker, base, record, log }) {
  const page = await context.newPage();
  page.on('pageerror', (e) => record('pageerror', page.url(), e.message, e.stack));
  page.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
  await page.route('**/__fields/*', (route) => route.fulfill({ contentType: 'text/html', body: PAGES.text }));
  const marks = page.locator('grammarfree-ui .mark');
  const card = page.locator('grammarfree-ui .card');
  const TEXT = 'We will recieve the parcel on Friday. Please confrim the address.';

  const typed = async (text) => {
    await page.locator('textarea').click();
    await page.locator('textarea').fill(text);
  };
  const visit = async (text, origin = base) => {
    await page.goto(`${origin}/__fields/text`);
    await typed(text);
  };
  // Waits for the marks to reach `n` and stay there, so late results can't slip past.
  const marked = async (n, what) => {
    for (let i = 0, held = 0; i < 100; i++) {
      held = (await marks.count()) === n ? held + 1 : 0;
      if (held === 8) return;
      await page.waitForTimeout(100);
    }
    throw new Error(`${what}: ${await marks.count()} underlines, not ${n}`);
  };
  const openFirst = async () => {
    const box = await marks.first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y - 6);
    await card.waitFor({ timeout: 5000 });
  };
  const stored = () => worker.evaluate(async () => JSON.stringify((await chrome.storage.local.get('dismissals')).dismissals ?? null));

  await visit(TEXT);
  await marked(2, 'two typos');
  await openFirst();
  await card.locator('.dismiss').click();
  await marked(1, 'after Dismiss');
  await visit(TEXT);
  await marked(1, 'the same text after a reload');
  for (const word of ['recieve', 'parcel', '127.0.0.1']) {
    if ((await stored()).includes(word)) throw new Error(`the remembered dismissals hold ${JSON.stringify(word)}`);
  }
  await typed('They recieve the post at noon.');
  await marked(1, 'the same typo in other text');
  await visit(TEXT, 'http://elsewhere.test');
  await marked(2, 'the same text on another site');
  log('a dismissal outlives a reload, for that text on that site only');

  await visit('Our freinds are late.');
  await marked(1, 'one typo');
  await openFirst();
  await card.locator('.dismiss').click();
  await page.locator('grammarfree-ui .pill-undo').click();
  await marked(1, 'after Undo');
  await visit('Our freinds are late.');
  await marked(1, 'an undone dismissal after a reload');
  log('Undo forgets the dismissal');

  await visit(TEXT);
  await marked(1, 'before turning the rule off');
  await openFirst();
  await card.getByRole('button', { name: 'More actions' }).click();
  await card.getByRole('menuitem', { name: 'Turn off the “Spelling” rule everywhere' }).click();
  await marked(0, 'with the Spelling rule off');
  await visit('Our freinds are late.');
  await marked(0, 'with the Spelling rule off, after a reload');

  const settings = await context.newPage();
  settings.on('pageerror', (e) => record('pageerror', settings.url(), e.message, e.stack));
  settings.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
  // A slow read holds back the page's own save, so closing it straight after the press loses
  // anything that only this page was going to write.
  await settings.addInitScript(() => {
    const get = chrome.storage.local.get.bind(chrome.storage.local);
    chrome.storage.local.get = async (...args) => {
      await new Promise((done) => setTimeout(done, 300));
      return get(...args);
    };
  });
  await settings.goto(new URL('options.html#writing', worker.url()).href);
  const back = settings.getByRole('button', { name: 'Turn the Spelling rule back on' });
  await settings.getByRole('list', { name: 'Rules you turned off' }).getByText(/misspelled words/).waitFor({ timeout: 10000 });
  await back.focus();
  await back.press('Enter');
  await back.waitFor({ state: 'detached', timeout: 5000 });
  await settings.close();
  await page.bringToFront();
  await page.locator('textarea').click();
  await marked(1, 'with the rule back on, without a reload');
  log('a rule turned off from a card stays off until Settings turns it back on');

  await worker.evaluate(() => chrome.storage.local.remove('dismissals'));
  await page.close();
}
