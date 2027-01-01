// Called by test-ext.mjs: grammarfree is reloaded under open pages, which is what an update does to them.
// A save made there can't arrive any more, so the page has to say so, and nothing may throw. Issue #73.
const NOTICE = 'Not saved: grammarfree was updated. Reload this page and try again';

/** Run this last: no page or worker from before can reach the extension afterwards. */
export async function testUpdated({ context, worker, base, record, log }) {
  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', (e) => record('pageerror after an update', page.url(), e.message, e.stack));
    page.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
    await page.route('**/__updated', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><textarea style="width:600px;height:160px;font-size:16px"></textarea>' }));
    await page.goto(`${base}/__updated`);
    return page;
  };
  // Chromium switches an unpacked extension off when it reloads, unless developer mode is on.
  const settings = await context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));

  // Nothing is drawn on this one until after the update.
  const untouched = await open();
  const page = await open();
  const ui = page.locator('grammarfree-ui');
  const marks = ui.locator('.mark');
  const pill = ui.locator('.pill');
  const openCard = async (i) => {
    const box = await marks.nth(i).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y - 6);
    await ui.locator('.card').waitFor({ timeout: 5000 });
  };
  const addWord = async () => {
    await ui.getByRole('button', { name: 'More actions' }).click();
    await ui.getByRole('menuitem', { name: /to dictionary$/ }).click();
  };
  const notice = async (what) => {
    await pill.waitFor({ timeout: 3000 }).catch(() => { throw new Error(`${what} after an update: nothing says it was not saved`); });
    const said = await pill.allInnerTexts();
    if (said.length !== 1 || said[0].trim() !== NOTICE) throw new Error(`${what} after an update: the page says ${JSON.stringify(said)}`);
  };
  await page.locator('textarea').fill('We will recieve the parcel on Friday. Please confrim the adress.');
  await marks.nth(2).waitFor({ state: 'attached', timeout: 20000 });

  await openCard(0);
  const back = context.waitForEvent('serviceworker', { timeout: 15000 });
  await worker.evaluate(() => void setTimeout(() => chrome.runtime.reload(), 50));
  const updated = await back;
  await addWord();
  await notice('a word added from a card opened before');
  await openCard(0);
  await addWord();
  await notice('a word added from a card opened');
  await openCard(0);
  await ui.locator('.card .dismiss').click();
  await notice('a dismissal');

  await untouched.bringToFront();
  await untouched.locator('textarea').click();
  await untouched.locator('textarea').pressSequentially('teh end');
  await untouched.waitForTimeout(500);
  const words = (await updated.evaluate(() => chrome.storage.local.get('settings'))).settings?.dictionary ?? [];
  if (words.length) throw new Error(`the words were saved after all: ${JSON.stringify(words)}. Then the page should not say they were not`);
  log('after an update, an open page says what it could not save, and nothing throws');
}
