import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activeOn, addReport, clearReports, DEFAULT_SETTINGS, loadReports, loadSettings, migrateSettings, nextWake, pauseEnd, REPORTS_MAX,
  SETTINGS_VERSION, updateSettings,
} from '../src/core/storage';
import { blankStyle } from '../src/core/styles';

let stored: Record<string, unknown> = {};
vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: async (key: string | null) => structuredClone(key === null ? stored : { [key]: stored[key] }),
      set: async (items: Record<string, unknown>) => { Object.assign(stored, structuredClone(items)); },
    },
  },
});

describe('updateSettings', () => {
  beforeEach(() => { stored = {}; });

  it('applies a function to what is stored, keeping changes made elsewhere', async () => {
    // A page loaded the settings before another page turned a site off.
    const seen = await loadSettings();
    await updateSettings((s) => ({ disabledSites: [...s.disabledSites, 'private.example'] }));

    await updateSettings((s) => ({ disabledSites: [...s.disabledSites, 'other.example'] }));
    expect((await loadSettings()).disabledSites).toEqual(['private.example', 'other.example']);

    // The object form still writes exactly what it is given.
    await updateSettings({ disabledSites: [...seen.disabledSites, 'stale.example'] });
    expect((await loadSettings()).disabledSites).toEqual(['stale.example']);
  });

  it('fills fields added since the settings were saved', async () => {
    stored.settings = { enabled: false };
    const s = await loadSettings();
    expect(s.enabled).toBe(false);
    expect(s.savedProviders).toEqual(DEFAULT_SETTINGS.savedProviders);
  });

  it('fills the buddy\'s settings one field at a time', async () => {
    stored.settings = {};
    expect((await loadSettings()).buddy).toEqual({ color: 'lemon', motion: 'lively' });
    stored.settings = { buddy: { color: 'mint' } };
    expect((await loadSettings()).buddy).toEqual({ color: 'mint', motion: 'lively' });
  });

  it('moves a stored Gemini setup off the retired default model', async () => {
    stored.settings = {
      provider: { kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', apiKey: 'k', model: 'gemini-2.5-flash-lite' },
      savedProviders: { gemini: { kind: 'gemini', apiKey: 'k', model: 'gemini-2.5-flash-lite' }, ollama: { kind: 'ollama', model: 'llama3.2' } },
    };
    const s = await loadSettings();
    expect(s.provider).toEqual({ kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', apiKey: 'k', model: 'gemini-3.5-flash-lite' });
    expect(s.savedProviders.gemini?.model).toBe('gemini-3.5-flash-lite');
    expect(s.savedProviders.ollama).toEqual({ kind: 'ollama', model: 'llama3.2' });
  });

  it('keeps any other Gemini model, and models of other providers', async () => {
    stored.settings = { provider: { kind: 'gemini', apiKey: 'k', model: 'gemini-3.8-flash' } };
    expect((await loadSettings()).provider.model).toBe('gemini-3.8-flash');
    stored.settings = { provider: { kind: 'openai-compatible', apiKey: 'k', model: 'gemini-2.5-flash-lite' } };
    expect((await loadSettings()).provider.model).toBe('gemini-2.5-flash-lite');
  });

  it.each([
    ['the OpenAI address', { baseUrl: 'https://api.openai.com/v1' }],
    ['no saved address', {}],
    ['an OpenAI address with a trailing slash', { baseUrl: 'https://api.openai.com/v1/' }],
  ])('moves active and saved OpenAI setups off the retired default with %s', async (_label, address) => {
    const active = { kind: 'openai-compatible', apiKey: 'active-key', model: 'gpt-5-mini', ...address };
    const saved = { ...active, apiKey: 'saved-key' };
    stored.settings = { provider: active, savedProviders: { 'openai-compatible': saved } };

    const s = await loadSettings();
    expect(s.provider).toEqual({ ...active, model: 'gpt-6-luna' });
    expect(s.savedProviders['openai-compatible']).toEqual({ ...saved, model: 'gpt-6-luna' });
  });

  it.each([
    ['another host', { baseUrl: 'https://openrouter.ai/api/v1' }],
    ['a lookalike host', { baseUrl: 'https://api.openai.com.example.org/v1' }],
    ['another OpenAI model', { model: 'gpt-6.1-terra' }],
    ['a malformed address', { baseUrl: 'api.openai.com/v1' }],
    ['another provider kind', { kind: 'lmstudio' }],
  ])('keeps the stored model for %s', async (_label, fields) => {
    const provider = { kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'gpt-5-mini', ...fields };
    stored.settings = { provider, savedProviders: { 'openai-compatible': provider } };

    const s = await loadSettings();
    expect(s.provider).toEqual(provider);
    expect(s.savedProviders['openai-compatible']).toEqual(provider);
  });

  it('defaults new installs to Gemini 3.5 Flash-Lite', async () => {
    expect((await loadSettings()).provider.model).toBe('gemini-3.5-flash-lite');
  });
});

describe('migrateSettings', () => {
  const NOW = Date.UTC(2026, 10, 5, 12);

  it('moves version 1 settings to version 2, keeping everything the user set', () => {
    const v1 = {
      provider: { kind: 'ollama', model: 'llama3.2' },
      enabled: true,
      disabledSites: ['a.example', 'a.example', 7],
      goals: { formality: 'formal' },
      dialect: 'british',
      categories: { engagement: false },
      dictionary: ['grammarfree', 'Harper'],
      buddy: { color: 'mint' },
    };
    const s = migrateSettings(v1, NOW);
    expect(s.version).toBe(SETTINGS_VERSION);
    expect(s).toMatchObject({
      provider: { kind: 'ollama', model: 'llama3.2' },
      disabledSites: ['a.example'],
      goals: { ...DEFAULT_SETTINGS.goals, formality: 'formal' },
      dialect: 'british',
      categories: { clarity: true, engagement: false, delivery: true },
      dictionary: ['grammarfree', 'Harper'],
      buddy: { color: 'mint', motion: 'lively' },
      showBuddy: true,
      pausedUntil: null,
      sitePauses: {},
      styles: [],
      activeStyle: null,
      siteStyles: {},
    });
  });

  it('treats missing or broken storage as a new install', () => {
    expect(migrateSettings(undefined, NOW)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings('garbage', NOW)).toEqual(DEFAULT_SETTINGS);
  });

  it('cleans version 2 data: bad styles, unknown style ids and expired pauses go', () => {
    const s = migrateSettings({
      version: 2,
      styles: [{ id: 'style:a', name: 'A' }, { name: '' }],
      activeStyle: 'style:gone',
      siteStyles: { 'x.example': 'style:a', 'y.example': 'style:gone', 'z.example': 'builtin:plain', 'w.example': 3 },
      pausedUntil: NOW - 1,
      sitePauses: { 'old.example': NOW - 1, 'now.example': NOW + 1000 },
    }, NOW);
    expect(s.styles.map((x) => x.id)).toEqual(['style:a']);
    expect(s.activeStyle).toBeNull();
    expect(s.siteStyles).toEqual({ 'x.example': 'style:a', 'z.example': 'builtin:plain' });
    expect(s.pausedUntil).toBeNull();
    expect(s.sitePauses).toEqual({ 'now.example': NOW + 1000 });
  });

  it('keeps fields and the version from a newer build', () => {
    const s = migrateSettings({ version: 9, futureThing: { a: 1 } }, NOW) as typeof DEFAULT_SETTINGS & { futureThing?: unknown };
    expect(s.version).toBe(9);
    expect(s.futureThing).toEqual({ a: 1 });
  });

  it('writes the new version back on the next save', async () => {
    stored = { settings: { enabled: false } };
    await updateSettings({ showBuddy: false });
    expect(stored.settings).toMatchObject({ version: SETTINGS_VERSION, enabled: false, showBuddy: false, styles: [] });
  });

  it("leaves a newer build's data alone when saving one change", async () => {
    const future = { id: 'style:future', name: 'Future', tone: 'sardonic' };
    stored = { settings: { version: SETTINGS_VERSION + 1, styles: [future], activeStyle: 'style:future', showBuddy: true } };
    await updateSettings({ showBuddy: false });
    expect(stored.settings).toEqual({ version: SETTINGS_VERSION + 1, styles: [future], activeStyle: 'style:future', showBuddy: false });

    // Adding a style keeps the unreadable one, and a known style keeps its unknown fields.
    const known = { id: 'style:known', name: 'Known', tone: 'warm', sparkle: 3 };
    stored = { settings: { version: SETTINGS_VERSION + 1, styles: [known, future] } };
    await updateSettings((s) => ({ styles: [...s.styles.map((x) => ({ ...x, name: 'Renamed' })), { ...blankStyle(), id: 'style:new', name: 'New' }] }));
    const styles = (stored.settings as { styles: Record<string, unknown>[] }).styles;
    expect(styles.map((x) => x.id)).toEqual(['style:known', 'style:new', 'style:future']);
    expect(styles[0]).toMatchObject({ name: 'Renamed', sparkle: 3 });
  });
});

describe('pauses', () => {
  const NOW = new Date(2026, 10, 5, 15, 30).getTime();
  const s = { ...DEFAULT_SETTINGS };

  it('checks on a site unless switched off, paused everywhere or paused there', () => {
    expect(activeOn(s, 'a.example', NOW)).toBe(true);
    expect(activeOn({ ...s, enabled: false }, 'a.example', NOW)).toBe(false);
    expect(activeOn({ ...s, pausedUntil: NOW + 1 }, 'a.example', NOW)).toBe(false);
    expect(activeOn({ ...s, pausedUntil: NOW - 1 }, 'a.example', NOW)).toBe(true);
    expect(activeOn({ ...s, disabledSites: ['a.example'] }, 'a.example', NOW)).toBe(false);
    expect(activeOn({ ...s, sitePauses: { 'a.example': NOW + 1 } }, 'a.example', NOW)).toBe(false);
    expect(activeOn({ ...s, sitePauses: { 'a.example': NOW + 1 } }, 'b.example', NOW)).toBe(true);
  });

  it('ends a pause in an hour or at the next local midnight', () => {
    expect(pauseEnd('hour', NOW)).toBe(NOW + 3600_000);
    expect(new Date(pauseEnd('tomorrow', NOW))).toEqual(new Date(2026, 10, 6));
  });

  it('wakes at the soonest pause end', () => {
    expect(nextWake({ pausedUntil: NOW + 50, sitePauses: { 'a.example': NOW + 10 } }, 'a.example', NOW)).toBe(NOW + 10);
    expect(nextWake({ pausedUntil: null, sitePauses: {} }, 'a.example', NOW)).toBeNull();
  });
});

describe('reports', () => {
  beforeEach(() => { stored = {}; });

  it('keeps the latest reports up to the limit', async () => {
    const r = { at: 1, host: 'h', category: 'correctness' as const, source: 'local' as const, title: 't', original: 'o', replacement: 'r', context: 'c' };
    for (let i = 0; i < REPORTS_MAX + 3; i++) await addReport({ ...r, at: i });
    const list = await loadReports();
    expect(list).toHaveLength(REPORTS_MAX);
    expect(list[0]!.at).toBe(3);
    await clearReports();
    expect(await loadReports()).toEqual([]);
  });
});
