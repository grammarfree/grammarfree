// Called by test-ext.mjs: a change made on the Settings page or in the popup survives closing it at
// once, whether the worker is awake or asleep, and keeps what others changed meanwhile. Issue #52.

const START = { localChecks: true, strictness: 'balanced', showBuddy: true, dictionary: ['kept', 'gone'] };
const CONTROLS = [
  { what: 'a switch', on: 'options.html', press: (p) => p.getByRole('switch', { name: 'Instant checks on this device' }).click(), saved: (s) => !s.localChecks },
  { what: 'a choice', on: 'options.html', press: (p) => p.getByRole('group', { name: 'Suggestion strength' }).getByRole('button', { name: 'Thorough' }).click(), saved: (s) => s.strictness === 'thorough' },
  { what: 'a word added', on: 'options.html', prepare: (p) => p.getByLabel('Word to add').fill('mine'), press: (p) => p.getByRole('button', { name: 'Add word' }).click(), saved: (s) => s.dictionary.includes('mine') },
  { what: 'a word removed', on: 'options.html', press: (p) => p.getByRole('button', { name: 'Remove gone' }).click(), saved: (s) => !s.dictionary.includes('gone') },
  { what: 'a switch in the popup', on: 'popup.html', press: (p) => p.getByRole('switch', { name: 'Buddy in text fields' }).click(), saved: (s) => !s.showBuddy },
];

/** Run this last: it closes the other pages and stops the worker they talk to. */
export async function testClosing({ context, worker, record, log }) {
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
  await other.close();
}
