import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearGeminiKey, switchProvider } from '../entrypoints/welcome/setup';
import { signedOutPatch, useChatGpt } from '../src/core/chatgpt/settings';
import { remember } from '../src/core/dismissals';
import { addReport, changeSettings, eraseAll, leftChange, loadSettings, saveLeftChanges, SETTINGS_VERSION, updateSettings, withWord, type SettingsPatch } from '../src/core/storage';
import { blankStyle, exportStyles, importStyles, STYLE_LIMITS } from '../src/core/styles';
import type { ProviderConfig, Settings } from '../src/core/types';

/*
  Changes made on extension pages. The stand-in below plays Chrome: pages and the worker share its
  storage and locks, and a page that closes gets no more answers and loses its locks, but what it
  had already sent to storage still lands.
*/

const pages = new AsyncLocalStorage<string>();
const closed = new Set<string>();
const here = () => pages.getStore() ?? 'test';
/** An answer Chrome sends to whoever asked, unless that page has closed. */
async function answer<T>(work: () => T): Promise<T> {
  const who = here();
  try {
    return work();
  } finally {
    await new Promise((done) => setTimeout(done));
    if (closed.has(who)) await new Promise(() => {});
  }
}

let stored: Record<string, any> = {};
let quota = Infinity;
let removes = true;
let awake = true;
/** When set, holds a new page's first requests for a lock, which can reach Chrome after what it writes. */
let late: (() => void)[] | null = null;
const size = (items: object) => Object.entries(items).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
const local = {
  get: (key: string | string[] | null) => answer(() => structuredClone(key === null ? stored : Object.fromEntries([key].flat().map((k) => [k, stored[k]])))),
  set: (items: Record<string, unknown>) => answer(() => {
    // JSON, like Chrome: a field set to undefined is gone.
    const next = JSON.parse(JSON.stringify(items));
    if (size({ ...stored, ...next }) > quota) throw new Error('QUOTA_BYTES quota exceeded');
    Object.assign(stored, next);
    // As in entrypoints/background.ts.
    if (awake && leftChange(Object.fromEntries(Object.entries(next).map(([k, newValue]) => [k, { newValue }])))) void pages.run('worker', () => saveLeftChanges().catch(() => {}));
  }),
  remove: (keys: string | string[]) => answer(() => {
    if (!removes) throw new Error('IO error');
    for (const k of [keys].flat()) delete stored[k];
  }),
  clear: () => answer(() => { stored = {}; }),
};

interface Lock { name: string; clientId: string; mode: 'exclusive'; run?: () => void }
let held: Lock[] = [];
let pending: Lock[] = [];
const grant = () => {
  for (const l of [...pending]) {
    if (held.some((h) => h.name === l.name) || pending.find((p) => p.name === l.name) !== l) continue;
    pending = pending.filter((p) => p !== l);
    held.push(l);
    l.run!();
  }
};
const locks = {
  request: (name: string, ...rest: any[]) => new Promise((ok, no) => {
    const work = rest.at(-1);
    const lock: Lock = { name, clientId: here(), mode: 'exclusive' };
    const free = () => { held = held.filter((h) => h !== lock); grant(); };
    lock.run = AsyncResource.bind(() => void Promise.resolve().then(work).then(ok, no).finally(free));
    const ask = () => { pending.push(lock); grant(); };
    if (late && here() !== 'worker') late.push(ask);
    else ask();
  }),
  query: () => answer(() => ({ held: [...held], pending: [...pending] })),
};
const close = (page: string) => {
  closed.add(page);
  // Chrome frees a closed page's locks one by one, so a change's own lock can outlast the page's place in the queue.
  const free = (gone: (l: Lock) => boolean) => {
    held = held.filter((l) => l.clientId !== page || !gone(l));
    pending = pending.filter((l) => l.clientId !== page || !gone(l));
    grant();
  };
  free((l) => l.name === 'grammarfree:settings');
  setTimeout(() => free(() => true), 20);
};
vi.stubGlobal('chrome', { storage: { local, session: { get: async () => ({}), set: async () => {} } } });
vi.stubGlobal('navigator', { locks });

/** A page that shows `seen` and makes a change, as useSettings does. */
const change = (seen: Settings, patch: SettingsPatch, page = 'page') => pages.run(page, () => changeSettings(seen, patch));
/** The same, but the page closes at once. */
const changeAndClose = async (seen: Settings, ...patches: SettingsPatch[]) => {
  const page = `closing ${closed.size}`;
  for (const p of patches) void change(seen, p, page);
  close(page);
  await settle();
};
const settle = () => vi.waitFor(() => { if (held.length || pending.length) throw new Error('busy'); });
/** Holds the settings lock until called, so that whatever comes next has to wait. */
const block = () => { let free!: () => void; void locks.request('grammarfree:settings', () => new Promise<void>((done) => (free = done))); return () => free(); };
const waiting = () => Object.keys(stored).filter((k) => k.startsWith('change:'));

/** All that is left after an erase: a mark that says it happened. */
const ERASED = { settings: { version: SETTINGS_VERSION, erased: expect.any(String) } };

const add = (word: string) => (s: Settings) => ({ dictionary: withWord(s.dictionary, word) });
const style = (id: string, more = {}) => ({ ...blankStyle(), id: `style:${id}`, name: id, ...more });
const names = async () => (await loadSettings()).styles.map((s) => s.name);
const down = (id: string) => (s: Settings) => {
  const styles = [...s.styles];
  const i = styles.findIndex((x) => x.name === id);
  [styles[i], styles[i + 1]] = [styles[i + 1]!, styles[i]!];
  return { styles };
};
const gemini: ProviderConfig = { kind: 'gemini', baseUrl: 'https://g.example', model: 'g', apiKey: 'made-up-g' };
const other: ProviderConfig = { kind: 'openai-compatible', baseUrl: 'https://one.example', model: 'one', apiKey: 'made-up-one' };

beforeEach(async () => {
  await settle();
  [stored, quota, removes, awake, late] = [{}, Infinity, true, true, null];
});

describe('a change from an open page that is a moment behind', () => {
  it('clears the Gemini key where it is now', async () => {
    await updateSettings({ provider: other, savedProviders: { gemini } });
    let seen = await loadSettings();
    await updateSettings({ provider: gemini, savedProviders: { gemini, 'openai-compatible': other } });
    await change(seen, clearGeminiKey);
    expect(JSON.stringify(stored)).not.toContain('made-up-g');

    await updateSettings({ provider: gemini, savedProviders: { gemini } });
    seen = await loadSettings();
    await updateSettings({ provider: other, savedProviders: { gemini, 'openai-compatible': other } });
    await change(seen, clearGeminiKey);
    expect((await loadSettings()).provider).toEqual(other);
    expect(JSON.stringify(stored)).not.toContain('made-up-g');
  });

  it("switches to a provider's newest setup", async () => {
    await updateSettings({ provider: gemini, savedProviders: { 'openai-compatible': other } });
    const seen = await loadSettings();
    const newer = { ...other, baseUrl: 'https://two.example', model: 'two' };
    await updateSettings({ savedProviders: { 'openai-compatible': newer } });
    await change(seen, (s) => switchProvider(s, 'openai-compatible', { apiKey: 'made-up-two' }));
    expect((await loadSettings()).provider).toEqual({ ...newer, apiKey: 'made-up-two' });
  });

  it('saves a value the page already shows', async () => {
    await updateSettings({ provider: gemini });
    const seen = await loadSettings();
    for (const make of [change, changeAndClose]) {
      await updateSettings({ pausedUntil: 9e15, provider: other });
      await make(seen, { pausedUntil: null });
      // As Test connection does.
      await make(seen, (s) => ({ provider: gemini, savedProviders: { ...s.savedProviders, gemini } }));
      expect(await loadSettings()).toMatchObject({ pausedUntil: null, provider: gemini });
    }
  });

  it('adds no word that is there in another case', async () => {
    const seen = await loadSettings();
    await updateSettings(add('Kubernetes'));
    await change(seen, add('kubernetes'));
    expect((await loadSettings()).dictionary).toEqual(['Kubernetes']);
  });

  it('keeps to the limit on styles, and to both moves', async () => {
    await updateSettings({ styles: Array.from({ length: STYLE_LIMITS.count - 1 }, (_, i) => style(`s${i}`)) });
    let seen = await loadSettings();
    await updateSettings((s) => ({ styles: [...s.styles, style('last')] }));
    const file = exportStyles([style('imported')]);
    await change(seen, (s) => {
      const read = importStyles(file, s.styles);
      return read.ok ? { styles: [...s.styles, ...read.value] } : {};
    });
    expect(stored.settings.styles).toHaveLength(STYLE_LIMITS.count);
    expect((await names()).at(-1)).toBe('last');

    await updateSettings({ styles: ['a', 'b', 'c', 'd'].map((id) => style(id)) });
    seen = await loadSettings();
    await updateSettings(down('a'));
    await change(seen, down('c'));
    expect(await names()).toEqual(['b', 'a', 'd', 'c']);
  });

  it('is left to that page while others save', async () => {
    const seen = await loadSettings();
    const free = block();
    // Two pages wait their turn; the first to save sees the other's change but not that page's reasons.
    const both = [change(seen, add('Kubernetes'), 'one'), change(seen, add('kubernetes'), 'two')];
    await vi.waitFor(() => expect(waiting()).toHaveLength(2));
    free();
    await Promise.all(both);
    await settle();
    expect((await loadSettings()).dictionary).toEqual(['Kubernetes']);
    expect(Object.keys(stored)).toEqual(['settings']);
  });

  it('is never made twice', async () => {
    await updateSettings({ styles: ['a', 'b', 'c'].map((id) => style(id)) });
    const seen = await loadSettings();
    const free = block();
    const done = change(seen, down('a'));
    await vi.waitFor(() => expect(waiting()).toHaveLength(1));
    // Someone else has saved it before the page got its turn.
    stored = { settings: { ...stored.settings, ...down('a')(await loadSettings()) }, [waiting()[0]!]: null };
    free();
    await done;
    expect(await names()).toEqual(['b', 'a', 'c']);
  });
});

describe('a change from a page that closed at once', () => {
  it('is saved by the worker, awake or woken later', async () => {
    const seen = await loadSettings();
    await changeAndClose(seen, { enabled: false }, add('first'));
    expect(await loadSettings()).toMatchObject({ enabled: false, dictionary: ['first'] });
    awake = false;
    await changeAndClose(seen, { dialect: 'british' });
    expect((await loadSettings()).dialect).toBe('american');
    await saveLeftChanges();
    expect((await loadSettings()).dialect).toBe('british');
    expect(Object.keys(stored)).toEqual(['settings']);
  });

  it('is saved even when the worker was in line before its page', async () => {
    const seen = await loadSettings();
    late = [];
    // The page closes just after the worker, whose turn it is, saw it in line.
    vi.spyOn(locks, 'query').mockImplementationOnce(() => answer(() => {
      late!.forEach((ask) => ask());
      const seenNow = { held: [...held], pending: [...pending] };
      close('late');
      return seenNow;
    }));
    void change(seen, add('mine'), 'late');
    await vi.waitFor(() => expect(stored.settings?.dictionary).toEqual(['mine']));
    await settle();
    expect(waiting()).toEqual([]);
  });

  it('keeps the order it was made in when the clock goes back', async () => {
    awake = false;
    let t = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (t -= 5000));
    await changeAndClose(await loadSettings(), { strictness: 'light' }, { strictness: 'thorough' }, { strictness: 'light' }, { strictness: 'thorough' });
    clock.mockRestore();
    await saveLeftChanges();
    expect((await loadSettings()).strictness).toBe('thorough');
  });

  it.each(['page', 'worker'])('goes after an older change of the %s that is still waiting, and before a newer one', async (who) => {
    for (const version of [SETTINGS_VERSION, SETTINGS_VERSION + 1]) {
      for (const on of [true, false]) {
        awake = on;
        stored = { settings: { version, strictness: 'balanced' } };
        const seen = await loadSettings();
        const open = (strictness: Settings['strictness']) => (who === 'page' ? change(seen, { strictness }) : updateSettings({ strictness }));
        const shut = (strictness: Settings['strictness']) => {
          void change(seen, { strictness }, `shut ${closed.size}`);
          close(`shut ${closed.size}`);
        };
        const tick = () => new Promise((done) => setTimeout(done, 5));

        let free = block();
        const first = open('light');
        await tick();
        shut('thorough');
        await tick();
        free();
        await first;
        await settle();
        expect(stored).toEqual({ settings: expect.objectContaining({ version, strictness: 'thorough' }) });

        free = block();
        shut('balanced');
        await tick();
        const second = open('light');
        await tick();
        free();
        await second;
        await settle();
        expect(stored).toEqual({ settings: expect.objectContaining({ version, strictness: 'light' }) });
      }
    }
  });

  it('keeps what others changed since the page last looked', async () => {
    await updateSettings({ dictionary: ['kept', 'gone'], sitePauses: { 'a.example': 9e15, 'b.example': 9e15 } });
    const seen = await loadSettings();
    await updateSettings((s) => ({ ...add('elsewhere')(s), dialect: 'british', goals: { ...s.goals, formality: 'formal' }, sitePauses: { 'b.example': 9e15, 'c.example': 9e15 } }));

    await changeAndClose(seen, (s) => ({ dictionary: ['kept', 'mine'], goals: { ...s.goals, audience: 'expert' }, sitePauses: { 'a.example': 9e15 } }));
    const now = await loadSettings();
    expect(now.dictionary).toEqual(['kept', 'elsewhere', 'mine']);
    expect(now.dialect).toBe('british');
    expect(now.goals).toMatchObject({ audience: 'expert', formality: 'formal' });
    expect(now.sitePauses).toEqual({ 'c.example': 9e15 });
  });

  it('merges styles by id, and keeps the order of whoever moved them', async () => {
    await updateSettings({ styles: [style('a'), style('b'), style('c')] });
    const seen = await loadSettings();
    await updateSettings((s) => ({ styles: [s.styles[1]!, s.styles[0]!] }));
    await changeAndClose(seen, (s) => ({ styles: [...s.styles.map((x) => (x.name === 'b' ? x : { ...x, audience: 'mine' })), style('d')] }));
    expect(await names()).toEqual(['b', 'a', 'd']);
    expect((await loadSettings()).styles[1]).toMatchObject({ audience: 'mine' });

    const moved = await loadSettings();
    await updateSettings((s) => ({ styles: [...s.styles, style('e')] }));
    await changeAndClose(moved, (s) => ({ styles: [...s.styles].reverse() }));
    expect(await names()).toEqual(['d', 'a', 'b', 'e']);
  });

  it("never puts one provider's key with another's address, nor takes a site for a provider", async () => {
    await updateSettings({ provider: other, sitePauses: { kind: 9e15 } });
    const seen = await loadSettings();
    await updateSettings((s) => ({ provider: { ...other, baseUrl: 'https://two.example', apiKey: 'made-up-two' }, sitePauses: { ...s.sitePauses, 'c.example': 9e15 } }));
    await changeAndClose(seen, (s) => ({ provider: { ...other, model: 'm' }, sitePauses: { ...s.sitePauses, 'b.example': 9e15 } }));
    const now = await loadSettings();
    expect(now.provider).toEqual({ ...other, model: 'm' });
    expect(now.sitePauses).toEqual({ kind: 9e15, 'b.example': 9e15, 'c.example': 9e15 });
  });

  it('stores only what it touched over the settings of a newer build', async () => {
    const newer = { version: SETTINGS_VERSION + 1, dialect: 'martian', future: { a: 1 }, styles: [{ ...style('a'), extra: 1 }, { id: 'odd' }] };
    for (const make of [change, changeAndClose]) {
      stored = { settings: structuredClone(newer) };
      await make(await loadSettings(), (s) => ({ showBuddy: false, styles: s.styles.map((x) => ({ ...x, name: 'Renamed' })) }));
      expect(stored.settings).toEqual({ ...newer, showBuddy: false, styles: [{ ...style('a'), id: newer.styles[0]!.id, name: 'Renamed', extra: 1 }, { id: 'odd' }] });
    }
  });
});

describe('when storage is nearly full or fails', () => {
  const long = Array.from({ length: 24 }, (_, i) => `made-up-word-${i}`);

  it('keeps the change until it could be saved', async () => {
    await updateSettings({});
    const seen = await loadSettings();
    awake = false;
    await changeAndClose(seen, { dictionary: long });
    quota = 0;
    await saveLeftChanges().catch(() => {});
    expect(waiting()).toHaveLength(1);
    quota = Infinity;
    await saveLeftChanges();
    expect((await loadSettings()).dictionary).toEqual(long);
    expect(Object.keys(stored)).toEqual(['settings']);
  });

  it('saves a change that fits, though its copy does not', async () => {
    await updateSettings({});
    const seen = await loadSettings();
    const room = size(long);
    for (const spare of [0, 40, 80, room + 100, room + 200]) {
      await updateSettings({ dictionary: [] });
      quota = size({ settings: { ...stored.settings, dictionary: long } }) + spare;
      await change(seen, { dictionary: long });
      expect((await loadSettings()).dictionary, `${spare} spare`).toEqual(long);
      quota = Infinity;
    }
  });

  it('gives up its copy for room, and still saves a newer change after its own', async () => {
    await updateSettings({ strictness: 'light', dictionary: long });
    const final = { settings: stored.settings };
    await updateSettings({ strictness: 'balanced', dictionary: [] });
    const seen = await loadSettings();
    const free = block();
    const first = change(seen, { strictness: 'thorough', dictionary: long });
    await vi.waitFor(() => expect(waiting()).toHaveLength(1));
    void change(seen, { strictness: 'light' }, 'newer');
    close('newer');
    await vi.waitFor(() => expect(waiting()).toHaveLength(2));
    const [own, newer] = waiting().sort();
    // Room for the settings and one cleared copy, not two.
    quota = size({ ...final, [newer!]: null }) + own!.length;
    free();
    await first;
    await settle();
    expect(stored).toEqual(final);
  });

  it('says so, and leaves nothing behind, when the change does not fit at all', async () => {
    await updateSettings({});
    quota = size(stored) + 10;
    await expect(change(await loadSettings(), { dictionary: long })).rejects.toThrow('QUOTA');
    expect(waiting()).toEqual([]);
  });

  it('does not bring back an account when a saved change could not be removed', async () => {
    removes = false;
    await changeAndClose(await loadSettings(), (s) => useChatGpt(s, 'made-up@example.com'));
    expect((await loadSettings()).provider.account).toBe('made-up@example.com');
    await updateSettings(signedOutPatch);
    await saveLeftChanges();
    expect(JSON.stringify(stored)).not.toContain('made-up@');
  });

  it('saves a waiting change before a newer one, so signing out stays', async () => {
    awake = false;
    await changeAndClose(await loadSettings(), (s) => useChatGpt(s, 'made-up@example.com'), { showBuddy: false });
    await updateSettings(signedOutPatch);
    await saveLeftChanges();
    expect(await loadSettings()).toMatchObject({ showBuddy: false, provider: { kind: 'chatgpt' } });
    expect(JSON.stringify(stored)).not.toContain('made-up@');
  });
});

describe('erasing everything', () => {
  it('waits for a save under way and drops what is waiting', async () => {
    const seen = await loadSettings();
    // One half done, one behind it, one from a page that has closed, a report being added,
    // and a suggestion being dismissed.
    void change(seen, { provider: gemini }, 'one');
    void change(seen, add('two'), 'two');
    void addReport({ original: 'reported' } as never);
    void remember('example.com', [{ key: 'teh', sentence: 'Teh end' }]);
    void change(seen, { provider: other }, 'three');
    close('three');
    await pages.run('options', eraseAll);
    await settle();
    expect(stored).toEqual(ERASED);
  });

  it.each([true, false])('drops a change made on a page that has not heard of the erase, which then closes: %s', async (closes) => {
    await updateSettings({ provider: gemini });
    const seen = await loadSettings();
    await pages.run('options', eraseAll);
    if (closes) await changeAndClose(seen, { styles: [style('back', { instructions: 'made-up' })] }, { provider: gemini });
    else await change(seen, { provider: gemini });
    await settle();
    expect(stored).toEqual(ERASED);
    // Once it has, its changes count again.
    await change(await loadSettings(), { dialect: 'british' });
    expect(stored.settings.dialect).toBe('british');
  });

  it('tells one erase from the next', async () => {
    await pages.run('options', eraseAll);
    const seen = await loadSettings();
    await pages.run('options', eraseAll);
    await change(seen, { provider: gemini });
    expect(stored).toEqual(ERASED);
  });

  it('drops a change still waiting for its turn', async () => {
    const seen = await loadSettings();
    const free = block();
    const erased = pages.run('options', eraseAll);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const late = change(seen, { provider: gemini });
    await vi.waitFor(() => expect(waiting()).toHaveLength(1));
    free();
    await Promise.all([erased, late]);
    await settle();
    expect(stored).toEqual(ERASED);
  });

  it('drops a waiting change that had no room for its copy, but not the first one ever', async () => {
    for (const settings of [{ version: SETTINGS_VERSION, provider: gemini }, undefined]) {
      stored = settings ? { settings, reports: 'x'.repeat(2000) } : { reports: 'x'.repeat(2000) };
      const seen = await loadSettings();
      quota = size(stored) + 10;
      const free = block();
      const erased = settings && pages.run('options', eraseAll);
      const late = change(seen, { provider: other });
      await new Promise((done) => setTimeout(done, 5));
      expect(waiting()).toEqual([]);
      if (!settings) quota = Infinity;
      free();
      await Promise.all([erased, late]);
      await settle();
      if (settings) expect(stored).toEqual(ERASED);
      else expect(stored.settings.provider).toEqual(other);
    }
  });
});
