import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
  Two Settings tabs. The real Connection and Styles components run with their hooks stubbed, so
  no DOM is needed: a tab shows the settings it last read, another one saves, and then the first
  one's buttons are pressed.
*/

let cells: unknown[] = [];
let at = 0;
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
  useEffect: () => {},
  useId: () => 'id',
}));
let file = '';
vi.mock('../src/pages/files', () => ({ pickFile: async () => ({ name: 'made-up.json', text: file }), download: () => {}, datedName: () => '' }));

import { Connection, KeyField } from '../entrypoints/options/Connection';
import { Styles } from '../entrypoints/options/Styles';
import { changeSettings, loadSettings, SETTINGS_VERSION, updateSettings, type SettingsPatch } from '../src/core/storage';
import { blankStyle, exportStyles, STYLE_LIMITS } from '../src/core/styles';
import type { ProviderConfig, Settings } from '../src/core/types';

let stored: Record<string, any> = {};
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
  storage: {
    local: {
      get: async (keys: string | null) => structuredClone(keys === null ? stored : { [keys]: stored[keys] }),
      set: async (items: object) => void Object.assign(stored, structuredClone(items)),
      remove: async (keys: string | string[]) => [keys].flat().forEach((k) => delete stored[k]),
    },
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
  [cells, at] = [[], 0];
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
  return { find, press, alerts: () => render().filter((n) => n.props?.role === 'alert').map((n) => text(n)) };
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

beforeEach(() => {
  stored = {};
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

  it('is still added while there is room', async () => {
    await oneShort();
    const page = await tab(Styles);
    await page.press(button('New style'));
    expect(names()).toContain('New style');
    expect(page.alerts()).toEqual([]);
  });
});
