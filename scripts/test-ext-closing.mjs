// Called by test-ext.mjs: a change made on the Settings page or in the popup survives closing it at
// once, whether the worker is awake or asleep, and keeps what others changed meanwhile. A page that
// stays open changes what is stored, not what it shows, and erasing leaves nothing behind. Issue #52.

const START = { localChecks: true, strictness: 'balanced', showBuddy: true, dictionary: ['kept', 'gone'] };
const CONTROLS = [
  { what: 'a switch', on: 'options.html', press: (p) => p.getByRole('switch', { name: 'Instant checks on this device' }).click(), saved: (s) => !s.localChecks },
  { what: 'a choice', on: 'options.html', press: (p) => p.getByRole('group', { name: 'Suggestion strength' }).getByRole('button', { name: 'Thorough' }).click(), saved: (s) => s.strictness === 'thorough' },
  { what: 'a word added', on: 'options.html', prepare: (p) => p.getByLabel('Word to add').fill('mine'), press: (p) => p.getByRole('button', { name: 'Add word' }).click(), saved: (s) => s.dictionary.includes('mine') },
  { what: 'a word removed', on: 'options.html', press: (p) => p.getByRole('button', { name: 'Remove gone' }).click(), saved: (s) => !s.dictionary.includes('gone') },
  { what: 'a switch in the popup', on: 'popup.html', press: (p) => p.getByRole('switch', { name: 'Buddy in text fields' }).click(), saved: (s) => !s.showBuddy },
];

/** Run this last: it closes the other pages and stops the worker they talk to. */
export async function testClosing({ context, worker, base, record, log }) {
  const url = (path) => new URL(path, worker.url()).href;
  const open = async (path) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => record('pageerror', page.url(), e.message, e.stack));
    page.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
    await page.goto(url(path));
    await page.locator('h1').first().waitFor({ timeout: 10000 });
    return page;
  };
  // From here on the page neither sees what others change nor gets to save anything itself before it closes.
  const slowReads = () => {
    const get = chrome.storage.local.get.bind(chrome.storage.local);
    chrome.storage.local.get = async (...args) => {
      await new Promise((done) => setTimeout(done, 10000));
      return get(...args);
    };
  };

  // A second Settings tab, open throughout.
  const other = await open('options.html');
  for (const page of context.pages()) if (page !== other) await page.close();
  const cdp = await context.newCDPSession(other);
  await cdp.send('ServiceWorker.enable');
  const sleep = async () => {
    // Stopped halfway, it would never answer what the open pages have just asked.
    await other.waitForTimeout(500);
    await cdp.send('ServiceWorker.stopAllWorkers');
    await other.waitForFunction(async () => !(await chrome.runtime.getContexts({ contextTypes: ['BACKGROUND'] })).length, null, { timeout: 5000 });
  };
  const everything = () => other.evaluate(() => chrome.storage.local.get(null));
  const erase = (when) => Promise.all([
    other.waitForEvent('load', { timeout: 30000 }),
    other.getByRole('button', { name: 'Erase all grammarfree data' }).click({ timeout: 30000 }),
  ]).catch((e) => { throw new Error(`${when}: Settings did not erase and reload within 30s: ${e.message}`); });

  for (const [asleep, controls] of [[false, CONTROLS], [true, CONTROLS.slice(-2)]]) {
    for (const { what, on, prepare, press, saved } of controls) {
      const when = `${what}, with the worker ${asleep ? 'asleep' : 'awake'}`;
      await other.evaluate(async (start) => {
        const { settings } = await chrome.storage.local.get('settings');
        await chrome.storage.local.set({ settings: { ...settings, ...start } });
      }, START);
      const page = await open(on);
      await prepare?.(page);
      await page.evaluate(slowReads);
      await other.evaluate(() => chrome.runtime.sendMessage({ type: 'add-word', word: 'elsewhere' }));
      if (asleep) await sleep();
      await press(page);
      await page.close();

      let all = {};
      const left = () => Object.keys(all).filter((k) => k.startsWith('change:')).length;
      for (let i = 0; i < 50; i++) {
        all = await everything();
        if (saved(all.settings) && !left()) break;
        await other.waitForTimeout(100);
      }
      if (!saved(all.settings)) throw new Error(`${when}: the change was lost when its page closed at once`);
      for (const word of ['kept', 'elsewhere']) {
        if (!all.settings.dictionary.includes(word)) throw new Error(`${when}: saving it dropped ${JSON.stringify(word)}, which it hadn't touched`);
      }
      if (left()) throw new Error(`${when}: ${left()} change(s) left behind after saving`);
    }
  }
  log('a change in Settings or the popup survives closing it at once, and keeps changes made elsewhere');

  // This page never hears what others change, so it adds a word that is there by now in another case.
  const stale = await context.newPage();
  await stale.addInitScript(() => (chrome.storage.onChanged.addListener = () => {}));
  await stale.goto(url('options.html'));
  await stale.getByLabel('Word to add').fill('Elsewhere2');
  await other.evaluate(() => chrome.runtime.sendMessage({ type: 'add-word', word: 'elsewhere2' }));
  await stale.getByRole('button', { name: 'Add word' }).click();
  await stale.waitForTimeout(500);
  const twice = (await everything()).settings.dictionary.filter((w) => w.toLowerCase() === 'elsewhere2');
  if (twice.length !== 1) throw new Error(`a page that was behind changed what it showed, not what was stored: ${JSON.stringify(twice)}`);
  log('a page that is behind still changes what is stored');

  // Erased while that page is between reading the settings and writing them.
  await stale.evaluate(() => {
    const set = chrome.storage.local.set.bind(chrome.storage.local);
    chrome.storage.local.set = async (items) => {
      if ('settings' in items) await new Promise((done) => setTimeout(done, 500));
      return set(items);
    };
  });
  await stale.getByRole('switch', { name: 'Instant checks on this device' }).click();
  await stale.waitForTimeout(100);
  other.on('dialog', (d) => d.accept());
  await erase('erasing during a save');
  await other.waitForTimeout(1000);
  // What an erase leaves: the mark that it happened (Settings.erased), and nothing else.
  const onlyMark = async (when) => {
    const { settings, ...rest } = await everything();
    const { version, erased, ...kept } = settings ?? {};
    const back = [...Object.keys(rest), ...Object.keys(kept)];
    if (back.length || typeof erased !== 'string') throw new Error(`${when} left ${back.join(', ') || 'no mark'} behind`);
  };
  await onlyMark('erasing during a save');
  log('erasing during a save leaves nothing behind');
  await stale.close();

  // A web page and an Undo are open in other tabs while everything is erased, once with the site on and once with it off.
  const site = await context.newPage();
  await site.goto(`${base}/try`);
  const tab = () => other.evaluate(async (match) => {
    const [{ id }] = await chrome.tabs.query({ url: match });
    return { host: (await chrome.storage.session.get(null))[`painted:${id}`], badge: await chrome.action.getBadgeText({ tabId: id }) };
  }, `${new URL(base).origin.replace(/:\d+$/, '')}/*`);
  const tabIs = async (when, want) => {
    let now;
    for (let i = 0; i < 50; i++) {
      now = await tab();
      if (Object.entries(want).every(([k, v]) => now[k] === v)) return;
      await other.waitForTimeout(100);
    }
    throw new Error(`${when}: expected ${JSON.stringify(want)} for the web page's tab, got ${JSON.stringify(now)}`);
  };
  const { hostname } = new URL(base);
  await tabIs('a page that opened', { host: hostname, badge: '' });
  // Keys typed in two more tabs: one saved and still in its field, one not saved yet.
  const welcome = await open('welcome.html#ai');
  await welcome.locator('summary').first().click();
  await welcome.getByRole('button', { name: 'Create an OpenAI API key' }).click();
  const typed = await context.newPage();
  await typed.addInitScript(() => {
    const later = window.setTimeout;
    window.setTimeout = (f, ms, ...rest) => later(f, ms === 400 ? 4000 : ms, ...rest);
  });
  await typed.goto(url('options.html'));
  await typed.locator('.provider-card', { hasText: 'Claude' }).click();
  await typed.locator('.provider-setup').getByLabel('API key').fill('made-up-typed');
  const undoing = await open('options.html');
  await undoing.getByRole('button', { name: 'New style', exact: true }).click();
  await undoing.getByRole('button', { name: 'Delete New style' }).click();
  await undoing.getByRole('button', { name: 'Undo', exact: true }).waitFor();
  const key = welcome.getByLabel('API key').first();
  await key.evaluate((el) => {
    // Typed, and the page's own timer has not run yet.
    const later = window.setTimeout;
    window.setTimeout = (f, ms, ...rest) => later(f, ms === 600 ? 4000 : ms, ...rest);
    el.value = 'made-up-welcome';
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await erase('erasing with a typed key still to save');
  await undoing.getByRole('button', { name: 'Undo', exact: true }).waitFor({ state: 'detached', timeout: 5000 });
  await tabIs('after an erase', { host: '', badge: '' });
  await typed.waitForFunction(() => !document.querySelector('.provider-setup input')?.value, null, { timeout: 5000 });
  // Erased with the key still in the field: leaving the field must not save it.
  if (await key.count()) {
    await key.focus();
    await key.blur();
  }
  await typed.waitForTimeout(4200);
  await onlyMark('an erase with a typed key still to save');
  await typed.close();
  await welcome.close();
  await other.evaluate((host) => chrome.storage.local.set({ settings: { disabledSites: [host] } }), hostname);
  await tabIs('a site switched off after an erase', { badge: 'off' });
  // The page that was off is busy, so it hears of the erase only after it. Its site stays forgotten.
  const busy = site.evaluate(() => { for (const end = Date.now() + 1500; Date.now() < end;); });
  await erase('erasing while the site is off');
  await busy;
  await other.waitForTimeout(1000);
  await tabIs('erasing while the site is off', { host: '', badge: '' });
  log('an erase takes away Undo and typed keys in other tabs, and the sites of open tabs, whose buttons still follow the settings');
  await undoing.close();
  await site.close();
  await other.close();
}
