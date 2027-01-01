// The kinds of field `pnpm test:ext` tries after /try. Each page is served in place by the browser
// (page.route), so nothing here needs the network.

const TYPO = 'I recieve teh package today.';
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const redoKey = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

// Four misspellings, most with several candidates.
const SLIPS = 'I recieve teh package and definately beleive it.';
const FIXED = 'I receive the package and definitely believe it.';

// Stands in for CKEditor 5: it edits its own text on `beforeinput` and puts back any other DOM change.
const CKEDITOR = `<!doctype html><div class="ck-editor__editable" contenteditable style="width:600px;min-height:120px;font:16px sans-serif"><p>${TYPO}</p></div>
<script>
const el = document.querySelector('div');
let text = ${JSON.stringify(TYPO)};
const undo = [];
const redo = [];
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
  redo.length = 0;
  text = text.slice(0, r.startOffset) + e.data + text.slice(r.endOffset);
  draw(r.startOffset + e.data.length);
});
el.addEventListener('keydown', (e) => {
  const [from, to] = e.shiftKey ? [redo, undo] : [undo, redo];
  if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || !from.length) return;
  e.preventDefault();
  to.push(text);
  text = from.pop();
  draw(text.length);
});
draw(text.length);
</script>`;

const PAGES = {
  ckeditor: CKEDITOR,
  input: '<!doctype html><input type="text" style="width:600px;font-size:16px">',
  rich: '<!doctype html><div contenteditable style="width:600px;min-height:120px;font:16px sans-serif"></div>',
  // A rich editor beside a field that rewrites what is typed in it, as an input mask does.
  two: `<!doctype html><div contenteditable style="width:600px;min-height:120px;font:16px sans-serif"></div>
<textarea spellcheck="false" oninput="this.value = this.value.toUpperCase()"></textarea>`,
  frame: '<!doctype html><iframe src="/__fields/inner" style="width:600px;height:0;border:0"></iframe>',
  inner: '<!doctype html><textarea style="width:500px;height:120px"></textarea>',
  search: `<!doctype html><input type="search" value="${TYPO}" style="width:500px;font-size:16px">`,
  // A form, an editor that indents on Tab, and a field with nothing after it to tab to.
  tab: `<!doctype html><style>textarea,input,div{display:block;width:600px;height:70px;margin:12px;font:16px sans-serif}</style>
<button id="top">Top</button><textarea id="area"></textarea><input id="line"><div id="rich" contenteditable></div><button id="next">Next</button>
<textarea id="code"></textarea><textarea id="last"></textarea>
<script>
const code = document.querySelector('#code');
code.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  e.preventDefault();
  code.title += e.shiftKey ? 'outdent ' : 'indent ';
});
</script>`,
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

  // What the worker sends for the right-click menu and the shortcuts, which a script can't reach.
  const tell = (page, type) => worker.evaluate(async ([url, type]) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    await chrome.tabs.sendMessage(tab.id, { type });
  }, [page.url(), type]);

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

  // Fix all, then one undo and one redo, in each kind of field it types into.
  const fixAll = async () => {
    for (const [name, selector] of [['text', 'textarea'], ['input', 'input'], ['rich', '[contenteditable]'], ['ckeditor', '.ck-editor__editable']]) {
      const page = await open(name);
      const field = page.locator(selector);
      await field.click();
      await field.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
      // Typed, so the field has its own undo history, except where the stand-in only takes its own edits.
      if (name === 'ckeditor') {
        await page.evaluate((text) => {
          const el = document.querySelector('.ck-editor__editable');
          const range = new StaticRange({ startContainer: el.firstChild.firstChild, startOffset: 0, endContainer: el.firstChild.firstChild, endOffset: el.textContent.length });
          el.dispatchEvent(new InputEvent('beforeinput', { cancelable: true, inputType: 'insertText', data: text, targetRanges: [range] }));
        }, SLIPS);
      } else await field.pressSequentially(SLIPS, { delay: 5 });
      const read = () => field.evaluate((el) => (el.value ?? el.innerText).trim());
      const expect = async (want, what) => {
        await page.waitForTimeout(500);
        const got = await read();
        if (got !== want) throw new Error(`${what} in the ${name} field gave ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
      };
      await underlined(page, `the ${name} field`);
      await page.waitForTimeout(800);
      await page.locator('grammarfree-ui .buddy-btn').click();
      const button = page.locator('grammarfree-ui .fix-all button');
      await button.waitFor({ timeout: 5000 }).catch(() => { throw new Error(`no Fix all button for ${name}`); });
      const label = (await button.innerText()).trim();
      if (!label.startsWith('Fix 4 ')) throw new Error(`Fix all offered ${JSON.stringify(label)} for four misspellings`);
      await button.click();
      await expect(FIXED, 'Fix all');
      await field.focus();
      await field.press(undoKey);
      await expect(SLIPS, 'one undo after Fix all');
      await field.press(redoKey);
      await expect(FIXED, 'one redo');
      await page.close();
    }
    log('Fix all takes one undo and one redo in a textarea, an input, a contenteditable and CKEditor');
  };

  // Across formatting and paragraphs nothing in between is retyped, so the browser has a step per stretch of
  // plain text. One press still takes them all back.
  const fixedIn = async (name, html, want) => {
    const page = await open(name);
    const field = page.locator('[contenteditable]');
    await field.evaluate((el, h) => { el.innerHTML = h; }, html);
    await field.click();
    await underlined(page, 'a formatted contenteditable');
    await page.waitForTimeout(800);
    await page.locator('grammarfree-ui .buddy-btn').click();
    await page.locator('grammarfree-ui .fix-all button').click({ timeout: 5000 });
    const reads = async (expected, what) => {
      await page.waitForTimeout(300);
      const now = await field.innerHTML();
      if (now !== expected) throw new Error(`${what} gave ${JSON.stringify(now)}, not ${JSON.stringify(expected)}`);
    };
    await reads(want, 'Fix all in formatted text');
    await field.focus();
    return { page, field, reads };
  };

  const fixAllFormatted = async () => {
    const html = '<p>I <b>recieve</b> teh package</p><p>and definately beleive it.</p>';
    const want = '<p>I <b>receive</b> the package</p><p>and definitely believe it.</p>';
    const { page, field, reads } = await fixedIn('rich', html, want);
    for (const [key, expected, what] of [[undoKey, html, 'one undo'], [redoKey, want, 'one redo'], [undoKey, html, 'another undo']]) {
      await field.press(key);
      await reads(expected, `${what} after Fix all in formatted text`);
    }
    log('Fix all leaves formatting alone, and is one undo and one redo across it');
    await page.close();
  };

  // The browser's history is the document's. Undo never takes back more than its own step once anything else is on it.
  const undoTakesNoMore = async () => {
    const two = (first, second) => `<p>${first}</p><p>${second}</p>`;
    const wrong = two('I recieve it', 'and definately so');
    const fixed = two('I receive it', 'and definitely so');
    const half = two('I recieve it', 'and definitely so');

    // The same correction made by hand leaves the text as Fix all had it on the way.
    let { page, field, reads } = await fixedIn('two', wrong, fixed);
    await field.press(undoKey);
    await reads(wrong, 'one undo after Fix all');
    const select = (from, to) => field.evaluate((el, [a, b]) => {
      const text = el.lastChild.firstChild;
      getSelection().setBaseAndExtent(text, a, text, b);
    }, [from, to]);
    await select(4, 14);
    // Each goes in at once: letter by letter, the browser may make several steps of it.
    await page.keyboard.insertText('definitely');
    await select(17, 17);
    await page.keyboard.insertText(', yes');
    await reads(half.replace('so', 'so, yes'), 'a correction by hand');
    await field.press(undoKey);
    await reads(half, 'undoing what was typed after a correction by hand');
    await page.close();

    // The page moves on to another field as soon as it hears the undo, and text goes in there.
    ({ page, field, reads } = await fixedIn('two', wrong, fixed));
    await field.evaluate((el) => el.addEventListener('input', () => {
      document.querySelector('textarea').focus();
      document.execCommand('insertText', false, 'typed elsewhere');
    }, { once: true }));
    await field.press(undoKey);
    await reads(half, 'an undo the page answered by moving on');
    const other = await page.locator('textarea').inputValue();
    if (other !== 'TYPED ELSEWHERE') throw new Error(`undoing a Fix all left ${JSON.stringify(other)} in another field`);
    await page.close();

    // Typed straight after Fix all. The browser may join it to the last fix or not; redo brings it back either way.
    ({ page, field, reads } = await fixedIn('two', wrong, fixed));
    await page.keyboard.type('d');
    const typed = two('I received it', 'and definitely so');
    await reads(typed, 'typing straight after Fix all');
    await field.press(undoKey);
    await page.waitForTimeout(300);
    const undone = await field.innerHTML();
    if (undone !== fixed && undone !== half) throw new Error(`undo after typing straight after Fix all gave ${JSON.stringify(undone)}`);
    await field.press(redoKey);
    await reads(typed, 'redo after typing straight after Fix all');
    await page.close();
    log('undo after a Fix all takes back nothing else, in the field or beside it');
  };

  // Run here, one at a time like the rest below.
  for (const test of [fixAll, fixAllFormatted, undoTakesNoMore]) await test();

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
    await tell(page, 'gf:check-on-demand');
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

  // A card that opened by itself never takes Tab, Shift+Tab or the focus. Issue #25.
  const tabKey = async () => {
    const page = await open('tab');
    const card = page.locator('grammarfree-ui .card');
    const opened = (what) => card.waitFor({ timeout: 15000 }).catch(() => { throw new Error(`no card opened for ${what}`); });
    const closed = (what) => card.waitFor({ state: 'detached', timeout: 5000 }).catch(() => { throw new Error(`the card stayed open after ${what}`); });
    const typeIn = async (id, text = 'The package will arive') => {
      await page.locator(`#${id}`).fill('');
      await page.locator(`#${id}`).focus();
      await page.keyboard.type(text, { delay: 10 });
      await opened(`a pause after typing in #${id}`);
    };
    const focusIs = async (want, what) => {
      await page.waitForTimeout(150);
      const got = await page.evaluate(() => document.activeElement.id || document.activeElement.localName);
      if (got !== want) throw new Error(`${what} left focus on ${got}, not ${want}`);
    };

    for (const [id, before, after] of [['area', 'top', 'line'], ['line', 'area', 'rich'], ['rich', 'line', 'next']]) {
      for (const [key, want] of [['Tab', after], ['Shift+Tab', before]]) {
        await typeIn(id);
        await page.keyboard.press(key);
        await focusIs(want, `${key} in #${id}`);
      }
      await typeIn(id);
      await page.keyboard.press('Escape');
      await closed(`Escape in #${id}`);
      await focusIs(id, `Escape in #${id}`);
    }
    await typeIn('code');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await focusIs('code', 'Tab and Shift+Tab in an editor that handles them');
    const got = await page.locator('#code').getAttribute('title');
    if (got !== 'indent outdent ') throw new Error(`an editor that handles Tab and Shift+Tab itself got ${JSON.stringify(got)}`);
    // Our own UI comes after the page's last field; Tab must leave the page, not enter the card or the buddy.
    await typeIn('last');
    await page.keyboard.press('Tab');
    await focusIs('body', "Tab in the page's last field");
    log('Tab and Shift+Tab stay the page\'s with a card that opened by itself');

    // The way in: the shortcut goes to the card that is open, not the first one, and the card says so.
    for (const id of ['area', 'line', 'rich']) {
      await typeIn(id, 'We shuold wait. The package will arive');
      const about = await card.locator('.accept').getAttribute('aria-label');
      const shortcut = await worker.evaluate(async () => (await chrome.commands.getAll()).find((c) => c.name === 'check-page').shortcut);
      const hint = await card.locator('.card-keys').innerText();
      if (!shortcut || !hint.includes(shortcut)) throw new Error(`the card's foot says ${JSON.stringify(hint)}, not how to get in (${shortcut})`);
      await tell(page, 'gf:check-page');
      await focusIs('grammarfree-ui', `the shortcut in #${id}`);
      const now = await card.locator('.accept').getAttribute('aria-label');
      if (now !== about) throw new Error(`the shortcut in #${id} went from the open card (${about}) to another (${now})`);
      await page.keyboard.press('Escape');
      await closed(`Escape in the card for #${id}`);
      await focusIs(id, `Escape in the card for #${id}`);
    }
    log('the shortcut moves into the open card, and Escape goes back to typing');

    // A card the user clicked open still takes Tab.
    await typeIn('area');
    const box = await marksIn(page).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y - 6);
    await page.keyboard.press('Tab');
    await focusIs('grammarfree-ui', 'Tab with a card the user clicked open');

    // Losing a focused card to a scroll must not make the next one that opens take the focus.
    await page.keyboard.press('Escape');
    await page.locator('#area').fill(`We shuold wait.\n${'All good here.\n'.repeat(20)}`);
    await page.locator('#area').press('ControlOrMeta+Home');
    await underlined(page, 'a long text');
    await tell(page, 'gf:check-page');
    await focusIs('grammarfree-ui', 'the shortcut in a long text');
    await page.locator('#area').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await closed('its word scrolled away');
    await typeIn('area');
    await focusIs('area', 'a card opening by itself after a focused one scrolled away');
    log('a clicked card takes Tab; one that opens by itself never takes the focus');
    await page.close();
  };

  // One at a time: a page in the background does not draw.
  for (const test of [ckeditor, growingFrame, searchBox, otherLanguage, tabKey]) await test();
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
