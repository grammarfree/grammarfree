import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPatch, changeSettings, loadSettings, saveLeftChanges, SETTINGS_VERSION, updateSettings, type SettingsPatch } from '../src/core/storage';
import { blankStyle } from '../src/core/styles';
import type { Settings } from '../src/core/types';

/* A change made on an extension page, saved over what is stored by then. */

let stored: Record<string, any> = {};
let reads = true;
vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: async (key: string | null) => (reads ? structuredClone(key === null ? stored : { [key]: stored[key] }) : new Promise(() => {})),
      // JSON, like Chrome: a field set to undefined is gone.
      set: async (items: Record<string, unknown>) => { Object.assign(stored, JSON.parse(JSON.stringify(items))); },
      remove: async (keys: string[]) => { for (const k of keys) delete stored[k]; },
    },
  },
});

/** A page that shows `seen` and makes a change, as useSettings does. */
const change = (seen: Settings, patch: SettingsPatch) => changeSettings(seen, applyPatch(seen, patch));
const add = (word: string) => (s: Settings) => ({ dictionary: [...s.dictionary, word] });
const style = (id: string, more = {}) => ({ ...blankStyle(), id: `style:${id}`, name: id, ...more });

beforeEach(() => { stored = {}; reads = true; });

describe('a change from a page', () => {
  it('is saved by the worker when the page closed before it could', async () => {
    const seen = await loadSettings();
    reads = false;
    // The page is gone while it waits to read: only what it sent at once is left.
    void change(seen, { enabled: false });
    void change({ ...seen, enabled: false }, add('first'));
    void change({ ...seen, enabled: false, dictionary: ['first'] }, { enabled: true, dialect: 'british' });
    reads = true;
    expect(stored.settings).toBeUndefined();
    await saveLeftChanges();
    expect(await loadSettings()).toMatchObject({ enabled: true, dictionary: ['first'], dialect: 'british' });
    expect(Object.keys(stored)).toEqual(['settings']);
  });

  it('keeps what others changed since the page last looked', async () => {
    await updateSettings({ dictionary: ['kept', 'gone'], sitePauses: { 'a.example': 9e15, 'b.example': 9e15 } });
    const seen = await loadSettings();
    await updateSettings((s) => ({ ...add('elsewhere')(s), dialect: 'british', goals: { ...s.goals, formality: 'formal' }, sitePauses: { 'b.example': 9e15, 'c.example': 9e15 } }));

    await change(seen, (s) => ({ dictionary: ['kept', 'mine'], goals: { ...s.goals, audience: 'expert' }, sitePauses: { 'a.example': 9e15 } }));
    const now = await loadSettings();
    expect(now.dictionary).toEqual(['kept', 'elsewhere', 'mine']);
    expect(now.dialect).toBe('british');
    expect(now.goals).toMatchObject({ audience: 'expert', formality: 'formal' });
    expect(now.sitePauses).toEqual({ 'c.example': 9e15 });
  });

  it('merges styles by id, and keeps the order of whoever moved them', async () => {
    await updateSettings({ styles: [style('a'), style('b'), style('c')] });
    const seen = await loadSettings();
    const names = async () => (await loadSettings()).styles.map((s) => s.name);
    await updateSettings((s) => ({ styles: [s.styles[1]!, { ...s.styles[0]!, goal: 'theirs' }] }));

    await change(seen, (s) => ({ styles: [...s.styles.map((x) => ({ ...x, audience: 'mine' })), style('d')] }));
    expect(await names()).toEqual(['b', 'a', 'd']);
    expect((await loadSettings()).styles[1]).toMatchObject({ goal: 'theirs', audience: 'mine' });

    const moved = await loadSettings();
    await updateSettings((s) => ({ styles: [...s.styles, style('e')] }));
    await change(moved, (s) => ({ styles: [...s.styles].reverse() }));
    expect(await names()).toEqual(['d', 'a', 'b', 'e']);
  });

  it("never puts one provider's key with another's address", async () => {
    const mine = { kind: 'openai-compatible' as const, baseUrl: 'https://one.example', apiKey: 'one' };
    await updateSettings({ provider: mine });
    const seen = await loadSettings();
    await updateSettings({ provider: { ...mine, baseUrl: 'https://two.example', apiKey: 'two' } });
    await change(seen, { provider: { ...mine, model: 'm' } });
    expect((await loadSettings()).provider).toEqual({ ...mine, model: 'm' });
  });

  it('stores only what it touched over the settings of a newer build', async () => {
    const newer = { version: SETTINGS_VERSION + 1, dialect: 'martian', future: { a: 1 }, styles: [{ ...style('a'), extra: 1 }, { id: 'odd' }] };
    stored.settings = newer;
    await change(await loadSettings(), (s) => ({ showBuddy: false, styles: s.styles.map((x) => ({ ...x, name: 'Renamed' })) }));
    expect(stored.settings).toEqual({ ...newer, showBuddy: false, styles: [{ ...style('a'), name: 'Renamed', extra: 1 }, { id: 'odd' }] });
  });
});
