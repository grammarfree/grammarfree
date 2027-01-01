import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
  Two Settings tabs. The real Connection and Styles components run with their hooks stubbed, so
  no DOM is needed: a tab shows the settings it last read, another one saves, and then the first
  one's buttons are pressed.
*/

let cells: unknown[] = [];
let at = 0;
/** What a component does as it mounts. */
let onMount: (() => void)[] = [];
const cell = (init: () => unknown) => {
  const i = at++;
  if (!(i in cells)) cells[i] = init();
  return i;
};
vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = cell(() => (typeof init === 'function' ? init() : init));
    return [cells[i], (v: unknown) => (cells[i] = typeof v === 'function' ? v(cells[i]) : v)];
  },
  useRef: (current: unknown) => cells[cell(() => ({ current }))],
  useEffect: (run: () => void, deps: unknown[]) => void (deps.length || onMount.push(run)),
  useId: () => 'id',
  useCallback: (f: unknown) => f,
}));
let file = '';
vi.mock('../src/pages/files', () => ({ pickFile: async () => ({ name: 'made-up.json', text: file }), download: () => {}, datedName: () => '' }));

import { Connection, KeyField } from '../entrypoints/options/Connection';
import { Styles } from '../entrypoints/options/Styles';
import { ConnectionResult } from '../src/pages/ConnectionResult';
import { changeSettings, eraseAll, loadSettings, SETTINGS_VERSION, updateSettings, type SettingsPatch } from '../src/core/storage';
import { blankStyle, exportStyles, STYLE_LIMITS } from '../src/core/styles';
import type { ProviderConfig, Request, Settings } from '../src/core/types';
import { SETUP_CHANGED } from '../src/core/storage';
import { useSettings } from '../src/pages/hooks';

let stored: Record<string, any> = {};
/** Chrome's question about access to a site, and the worker's answer to a connection test. */
let access: () => Promise<boolean>;
let tested: () => Promise<unknown>;
/** Messages to the worker, and what this page does when storage changes. */
let sent: Request[] = [];
let onChanged: ((changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void)[] = [];
const queues = new Map<string, Promise<unknown>>();
vi.stubGlobal('navigator', {
  locks: {
    request: (name: string, work: () => unknown) => {
      const run = (queues.get(name) ?? Promise.resolve()).then(work);
      queues.set(name, run.catch(() => {}));
      return run;
    },
    query: async () => ({ held: [], pending: [] }),
  },
});
vi.stubGlobal('window', globalThis);
vi.stubGlobal('chrome', {
  permissions: { request: () => access() },
  runtime: {
    sendMessage: async (req: Request) => {
      sent.push(req);
      return req.type === 'test' ? tested() : { ok: true, data: req.type === 'models' ? [] : null };
    },
  },
  storage: {
    local: {
      get: async (keys: string | null) => structuredClone(keys === null ? stored : { [keys]: stored[keys] }),
      set: async (items: object) => {
        Object.assign(stored, structuredClone(items));
        onChanged.forEach((f) => f(Object.fromEntries(Object.entries(items).map(([k, newValue]) => [k, { newValue }])), 'local'));
      },
      remove: async (keys: string | string[]) => [keys].flat().forEach((k) => delete stored[k]),
      clear: async () => {
        const gone = Object.fromEntries(Object.entries(stored).map(([k, oldValue]) => [k, { oldValue }]));
        stored = {};
        onChanged.forEach((f) => f(gone, 'local'));
      },
    },
    session: { get: async () => ({}), set: async () => {} },
    onChanged: { addListener: (f: (typeof onChanged)[number]) => void onChanged.push(f), removeListener: () => {} },
  },
});

type Node = { type?: unknown; props?: Record<string, any> };
function* nodes(node: unknown): Generator<Node> {
  if (Array.isArray(node)) for (const n of node) yield* nodes(n);
  else if (node && typeof node === 'object') {
    yield node as Node;
    yield* nodes((node as Node).props?.children);
  }
}
const text = (node: unknown): string =>
  Array.isArray(node) ? node.map(text).join('') : typeof node === 'object' ? text((node as Node | null)?.props?.children ?? '') : String(node);

/** A Settings tab showing what is stored now, which it does not read again. */
async function tab(component: typeof Connection | typeof Styles) {
  const shown = await loadSettings();
  const saves: Promise<unknown>[] = [];
  const update = (patch: SettingsPatch) => {
    const saved = changeSettings(shown, patch);
    saves.push(saved);
    return saved;
  };
  [cells, at, onMount, onChanged] = [[], 0, [], []];
  const render = () => {
    at = 0;
    return [...nodes(component({ settings: shown, update }))];
  };
  const find = (match: (n: Node) => boolean) => {
    const found = render().find(match);
    if (!found) throw new Error('not on the page');
    return found.props!;
  };
  const press = async (match: (n: Node) => boolean) => {
    find(match).onClick();
    await new Promise((done) => setTimeout(done));
    await Promise.all(saves);
    await new Promise((done) => setTimeout(done));
  };
  const settle = async () => {
    await new Promise((done) => setTimeout(done, 5));
    await Promise.all(saves);
    await new Promise((done) => setTimeout(done, 5));
  };
  return { find, press, render, settle, alerts: () => render().filter((n) => n.props?.role === 'alert').map((n) => text(n)) };
}

const labelled = (label: string) => (n: Node) => n.props?.['aria-label'] === label;
const button = (label: string) => (n: Node) => !!n.props?.onClick && text(n) === label;
const card = (name: string) => (n: Node) => n.props?.class === 'provider-card' && text(n).includes(name);
const chip = (name: string) => (n: Node) => n.props?.class === 'failover-chip' && text(n) === name;
/** The Remove button in the row of the backup at `index`. */
const removeButton = (index: number) => {
  let seen = 0;
  return (n: Node) => button('Remove')(n) && seen++ === index;
};

const gemini: ProviderConfig = { kind: 'gemini', baseUrl: 'https://g.example', model: 'g', apiKey: 'made-up-g' };
const other: ProviderConfig = { kind: 'openai-compatible', baseUrl: 'https://one.example', model: 'one', apiKey: 'made-up-one' };
const newer = { ...other, baseUrl: 'https://two.example', model: 'two', apiKey: 'made-up-two' };

/** All that is left after an erase: a mark that says it happened. */
const ERASED = { settings: { version: SETTINGS_VERSION, erased: expect.any(String) } };

const held = <T,>() => {
  let release!: (value: T) => void;
  const answer = new Promise<T>((ok) => (release = ok));
  return { ask: vi.fn(() => answer), release };
};

beforeEach(() => {
  [stored, sent] = [{}, []];
  access = async () => true;
  tested = async () => ({ ok: true, data: [] });
});

describe('testing the connection', () => {
  const results = (page: Awaited<ReturnType<typeof tab>>) => page.render().filter((n) => n.type === ConnectionResult).map((n) => n.props!.outcome.ok);

  it('saves what was typed, tests it and keeps the result', async () => {
    await updateSettings({ provider: gemini });
    const page = await tab(Connection);
    page.find((n) => n.type === KeyField).onChange('made-up-typed');
    await page.press(button('Test connection'));
    await page.settle();
    expect(stored.settings.provider.apiKey).toBe('made-up-typed');
    expect(stored.connection).toMatchObject({ ok: true });
    expect(results(page)).toEqual([true]);
  });

  it('asks for access within the click', async () => {
    await updateSettings({ provider: gemini });
    const page = await tab(Connection);
    const prompt = held<boolean>();
    access = prompt.ask;
    page.find(button('Test connection')).onClick();
    expect(prompt.ask).toHaveBeenCalledOnce();
  });

  it('keeps the result when nothing was ever saved', async () => {
    const page = await tab(Connection);
    await page.press(button('Test connection'));
    await page.settle();
    expect(stored.connection).toMatchObject({ ok: true });
    expect(results(page)).toEqual([true]);
  });

  it.each([false, true])("leaves another tab's newer key alone when nothing was typed here, access allowed: %s", async (allowed) => {
    await updateSettings({ provider: gemini, savedProviders: { gemini } });
    const behind = await tab(Connection);
    const rekeyed = { ...gemini, apiKey: 'made-up-new' };
    await updateSettings({ provider: rekeyed, savedProviders: { gemini: rekeyed } });
    access = async () => allowed;
    await behind.press(button('Test connection'));
    await behind.settle();
    expect(await loadSettings()).toMatchObject({ provider: rekeyed, savedProviders: { gemini: rekeyed } });
  });

  it('brings no key back when everything was erased before the click', async () => {
    await updateSettings({ provider: gemini });
    const behind = await tab(Connection);
    await eraseAll();
    await behind.press(button('Test connection'));
    await behind.settle();
    expect(JSON.stringify(stored)).not.toContain('made-up');
    expect(stored.connection).toBeUndefined();
    expect(results(behind)).toEqual([]);
  });

  it.each(['Chrome asks for access', 'its save waits'])('tests nothing when another provider is chosen while %s', async (when) => {
    await updateSettings({ provider: gemini });
    const page = await tab(Connection);
    const prompt = held<boolean>();
    const turn = held<void>();
    const test = vi.fn(tested);
    tested = test;
    if (when === 'its save waits') void navigator.locks.request('grammarfree:settings', turn.ask);
    else access = prompt.ask;
    page.find(button('Test connection')).onClick();
    await new Promise((done) => setTimeout(done, 5));
    page.find(card('Other API')).onClick();
    prompt.release(true);
    turn.release();
    await page.settle();
    expect(test).not.toHaveBeenCalled();
    expect(results(page)).toEqual([]);
    expect(page.find(button('Test connection')).disabled).toBe(false);
  });

  it.each([
    ['Chrome asks for access', 'a typed key'],
    ['the test runs', 'a typed key'],
    ['Chrome asks for access', 'nothing typed'],
    ['the test runs', 'nothing typed'],
  ])('restores nothing and claims no success when everything is erased while %s, with %s', async (when, typed) => {
    await updateSettings({ provider: gemini });
    const page = await tab(Connection);
    if (typed === 'a typed key') page.find((n) => n.type === KeyField).onChange('made-up-typed');
    const prompt = held<boolean>();
    const test = held<unknown>();
    if (when === 'the test runs') tested = test.ask;
    else access = prompt.ask;
    page.find(button('Test connection')).onClick();
    await vi.waitFor(() => expect(when === 'the test runs' ? test.ask : prompt.ask).toHaveBeenCalled());
    await page.settle();
    await eraseAll();
    prompt.release(true);
    test.release({ ok: true, data: [] });
    await page.settle();
    expect(stored).toEqual(ERASED);
    expect(results(page)).toEqual([]);
    expect(page.find(button('Test connection')).disabled).toBe(false);
  });
});

describe('a test that runs after another window chose a provider', () => {
  it('names the provider shown here, and says so when the worker refuses it', async () => {
    await updateSettings({ provider: gemini });
    const page = await tab(Connection);
    tested = async () => ({ ok: false, error: SETUP_CHANGED });
    await page.press(button('Test connection'));
    await page.settle();
    expect(sent).toContainEqual({ type: 'test', provider: gemini });
    expect(page.render().filter((n) => n.type === ConnectionResult).map((n) => n.props!.outcome)).toEqual([{ ok: false, message: SETUP_CHANGED }]);
    expect(stored.connection).toBeUndefined();
  });
});

describe("typing OpenAI's retired default model on its own address", () => {
  const openai = { ...other, baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.1' };
  const typed = async () => {
    await updateSettings({ provider: openai });
    const page = await tab(Connection);
    page.find((n) => n.props?.id === 'id-model').onInput({ currentTarget: { value: 'gpt-5-mini' } });
    return page;
  };
  const moved = { ...openai, model: 'gpt-6-luna' };

  it('tests the model it is saved as, and keeps the result', async () => {
    const page = await typed();
    await page.press(button('Test connection'));
    await page.settle();
    expect(sent).toContainEqual({ type: 'test', provider: moved });
    expect(stored.connection).toMatchObject({ ok: true });
    expect(page.find((n) => n.props?.id === 'id-model').value).toBe('gpt-6-luna');
  });

  it('refreshes the list with the model it is saved as', async () => {
    const page = await typed();
    await page.press(button('Refresh'));
    await page.settle();
    expect(sent).toContainEqual({ type: 'models', provider: moved });
  });
});

describe('refreshing the model list', () => {
  const asked = () => sent.filter((m) => m.type === 'models');

  it.each(['erased', 'replaced in another tab'])('sends nothing when the setup is %s while Chrome asks for access', async (how) => {
    await updateSettings({ provider: other });
    const page = await tab(Connection);
    const prompt = held<boolean>();
    access = prompt.ask;
    page.find(button('Refresh')).onClick();
    if (how === 'erased') await eraseAll();
    else await updateSettings({ provider: newer });
    prompt.release(true);
    await page.settle();
    expect(asked()).toEqual([]);
    expect(page.find(button('Refresh')).disabled).toBe(false);
  });

  it('sends nothing, and brings no key back, when a typed key is erased while Chrome asks', async () => {
    await updateSettings({ provider: other });
    const page = await tab(Connection);
    page.find((n) => n.type === KeyField).onChange('made-up-typed');
    const prompt = held<boolean>();
    access = prompt.ask;
    page.find(button('Refresh')).onClick();
    await page.settle();
    await eraseAll();
    prompt.release(true);
    await page.settle();
    expect(asked()).toEqual([]);
    expect(stored).toEqual(ERASED);
  });

  it('asks with the setup shown here, a key just typed included', async () => {
    await updateSettings({ provider: other });
    const page = await tab(Connection);
    page.find((n) => n.type === KeyField).onChange('made-up-typed');
    await page.press(button('Refresh'));
    await page.settle();
    expect(asked()).toEqual([{ type: 'models', provider: { ...other, apiKey: 'made-up-typed' } }]);
  });
});

describe('choosing a provider in a tab that is behind', () => {
  it("takes the provider's newest setup", async () => {
    await updateSettings({ provider: gemini, savedProviders: { gemini, 'openai-compatible': other } });
    const behind = await tab(Connection);
    await updateSettings({ savedProviders: { gemini, 'openai-compatible': newer } });
    await behind.press(card('Other API'));
    expect(await loadSettings()).toMatchObject({ provider: newer, savedProviders: { 'openai-compatible': newer, gemini } });
  });

  it('keeps the newest setup of the provider it leaves', async () => {
    await updateSettings({ provider: gemini, savedProviders: { gemini } });
    const behind = await tab(Connection);
    const rekeyed = { ...gemini, apiKey: 'made-up-new' };
    await updateSettings({ provider: rekeyed, savedProviders: { gemini: rekeyed } });
    await behind.press(card('Other API'));
    expect((await loadSettings()).savedProviders.gemini).toEqual(rekeyed);
  });

  it('keeps what was typed and not yet saved', async () => {
    await updateSettings({ provider: gemini });
    const page = await tab(Connection);
    page.find((n) => n.type === KeyField).onChange('made-up-typed');
    await page.press(card('Other API'));
    expect((await loadSettings()).savedProviders.gemini).toEqual({ ...gemini, apiKey: 'made-up-typed' });
  });
});

describe('editing backups in a tab that is behind', () => {
  const start = async () => {
    await updateSettings({ provider: gemini, fallbackProviders: ['anthropic', 'ollama'] });
    const behind = await tab(Connection);
    await updateSettings({ fallbackProviders: ['anthropic', 'ollama', 'openai-compatible'] });
    return behind;
  };
  const backups = async () => (await loadSettings()).fallbackProviders;

  it('adds to the stored list', async () => {
    await (await start()).press(chip('LM Studio'));
    expect(await backups()).toEqual(['anthropic', 'ollama', 'openai-compatible', 'lmstudio']);
  });

  it('removes from the stored list', async () => {
    await (await start()).press(removeButton(0));
    expect(await backups()).toEqual(['ollama', 'openai-compatible']);
  });

  it('moves within the stored list', async () => {
    await (await start()).press(labelled('Move Ollama up'));
    expect(await backups()).toEqual(['ollama', 'anthropic', 'openai-compatible']);
  });
});

describe('backups from a newer version', () => {
  it.each([SETTINGS_VERSION, SETTINGS_VERSION + 1])('are kept through edits of settings version %i', async (version) => {
    stored = { settings: { version, provider: gemini, fallbackProviders: ['made-up-ai', 'anthropic', 'ollama'] } };
    await updateSettings({ dialect: 'british' });
    expect(stored.settings.fallbackProviders).toEqual(['made-up-ai', 'anthropic', 'ollama']);

    await (await tab(Connection)).press(chip('LM Studio'));
    expect(stored.settings.fallbackProviders).toEqual(['anthropic', 'ollama', 'lmstudio', 'made-up-ai']);
    await (await tab(Connection)).press(labelled('Move Ollama up'));
    expect(stored.settings.fallbackProviders).toEqual(['ollama', 'anthropic', 'lmstudio', 'made-up-ai']);
    await (await tab(Connection)).press(removeButton(0));
    expect(stored.settings.fallbackProviders).toEqual(['anthropic', 'lmstudio', 'made-up-ai']);
    // Choosing a backup as the provider edits the list too.
    await (await tab(Connection)).press(card('Claude'));
    expect(stored.settings.fallbackProviders).toEqual(['lmstudio', 'made-up-ai']);
  });
});

describe('a backup hidden because it is the provider in use', () => {
  it.each([
    ['one this version does not know', SETTINGS_VERSION, ['made-up-ai', 'gemini', 'anthropic'], ['made-up-ai', 'anthropic']],
    ['settings from a newer version', SETTINGS_VERSION + 1, ['gemini', 'anthropic'], ['anthropic']],
  ])('does not come back when the provider changes, with %s', async (_, version, fallbackProviders, left) => {
    stored = { settings: { version, provider: gemini, fallbackProviders } };
    await (await tab(Connection)).press(card('LM Studio'));
    expect(stored.settings.fallbackProviders).toEqual(left);
    expect((await loadSettings()).fallbackProviders).toEqual(['anthropic']);
  });
});

describe('adding a style when another tab has taken the last place', () => {
  const style = (name: string) => ({ ...blankStyle(), id: `style:${name}`, name });
  const oneShort = () => updateSettings({ styles: Array.from({ length: STYLE_LIMITS.count - 1 }, (_, i) => style(`s${i}`)) });
  const takeLast = () => updateSettings((s) => ({ styles: [...s.styles, style('last')] }));
  const names = () => stored.settings.styles.map((s: { name: string }) => s.name);
  const full = `You can keep up to ${STYLE_LIMITS.count} styles.`;

  it.each(['New style', 'Duplicate s0', 'Duplicate Friendly'])('is refused and said, for %s', async (label) => {
    await oneShort();
    const behind = await tab(Styles);
    await takeLast();
    const before = names();
    await behind.press(label === 'New style' ? button(label) : labelled(label));
    expect(names()).toEqual(before);
    expect(behind.alerts()).toEqual([expect.stringContaining(full)]);
  });

  it('is refused and said, for an import', async () => {
    await oneShort();
    const behind = await tab(Styles);
    await takeLast();
    file = exportStyles([style('imported')]);
    await behind.press(button('Import styles'));
    expect(names()).not.toContain('imported');
    expect(behind.alerts()).toEqual([expect.stringContaining(full)]);
  });

  it('is refused and said, for undoing a delete', async () => {
    await oneShort();
    const page = await tab(Styles);
    await page.press(labelled('Delete s0'));
    await updateSettings((s) => ({ styles: [...s.styles, style('a'), style('b')] }));
    await page.press(button('Undo'));
    expect(names()).toHaveLength(STYLE_LIMITS.count);
    expect(names()).not.toContain('s0');
    expect(page.alerts()).toEqual([expect.stringContaining(full)]);
  });

  it('leaves the notice of a newer delete when an undo finishes late', async () => {
    await updateSettings({ styles: [style('s0'), style('s1')] });
    const page = await tab(Styles);
    await page.press(labelled('Delete s0'));
    page.find(button('Undo')).onClick();
    page.find(labelled('Delete s1')).onClick();
    await page.settle();
    expect(names()).toEqual(['s0']);
    await page.press(button('Undo'));
    expect(names()).toEqual(['s0', 's1']);
    expect(page.render().some(button('Undo'))).toBe(false);
  });

  it('says that a late undo was refused, and still offers to undo the newer delete', async () => {
    await oneShort();
    const page = await tab(Styles);
    await page.press(labelled('Delete s0'));
    await updateSettings((s) => ({ styles: [...s.styles, style('a'), style('b')] }));
    page.find(button('Undo')).onClick();
    page.find(labelled('Delete s1')).onClick();
    await page.settle();
    expect(page.alerts()).toEqual([expect.stringMatching(/“s0” couldn't be restored.*You can keep up to.*Deleted “s1”/)]);
    await page.press(button('Undo'));
    expect(names()).toContain('s1');
    expect(names()).not.toContain('s0');
  });

  it('is still added while there is room', async () => {
    await oneShort();
    const page = await tab(Styles);
    await page.press(button('New style'));
    expect(names()).toContain('New style');
    expect(page.alerts()).toEqual([]);
  });
});

describe('a page open while everything is erased in another tab', () => {
  const style = (name: string) => ({ ...blankStyle(), id: `style:${name}`, name, instructions: 'made-up secret' });

  it('cannot restore a deleted style with an Undo it still shows, even once something else was saved', async () => {
    await updateSettings({ styles: [style('s0')], siteStyles: { 'made-up.example': 'style:s0' } });
    const page = await tab(Styles);
    await page.press(labelled('Delete s0'));
    const { onClick: undo } = page.find(button('Undo'));
    await eraseAll();
    await undo();
    expect(stored).toEqual(ERASED);
    await updateSettings({ dialect: 'british' });
    await undo();
    expect(JSON.stringify(stored)).not.toContain('made-up');
  });

  it('saves nothing from before the erase once it shows the emptied settings, and then saves as usual', async () => {
    await updateSettings({ provider: gemini });
    [cells, at, onMount, onChanged] = [[], 0, [], []];
    const render = () => ((at = 0), useSettings());
    render();
    onMount.forEach((run) => run());
    await vi.waitFor(() => expect(render().settings?.provider).toEqual(gemini));
    // What a key field, its timer or an Undo on the page would save with.
    const before = render().update;
    await eraseAll();
    await vi.waitFor(() => expect(render().settings).toMatchObject({ erased: expect.any(String), provider: { kind: 'gemini' } }));
    expect(render().settings!.provider.apiKey).toBeUndefined();
    expect(await before({ provider: gemini })).toBe(false);
    expect(stored).toEqual(ERASED);
    await render().update({ dialect: 'british' });
    expect(stored.settings.dialect).toBe('british');
  });
});
