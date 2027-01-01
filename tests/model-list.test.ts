import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
  The model list Settings loads by itself. The real settings hook and Connection run here on a
  small stand-in for Preact's hooks that runs effects when their deps change and cleans them up,
  against a worker that refuses a setup which isn't the stored one, as the real one does.
*/

type Cell = { value?: unknown; deps?: unknown[]; cleanup?: unknown };
let cells: Cell[] = [];
let at = 0;
let effects: (() => void)[] = [];
let dirty = false;
const next = () => (cells[at++] ??= {});
const changed = (cell: Cell, deps: unknown[]) => {
  const was = cell.deps;
  cell.deps = deps;
  return !was || deps.some((d, i) => !Object.is(d, was[i]));
};
vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const cell = next();
    if (!('value' in cell)) cell.value = typeof init === 'function' ? init() : init;
    return [cell.value, (v: unknown) => {
      const value = typeof v === 'function' ? v(cell.value) : v;
      if (Object.is(value, cell.value)) return;
      cell.value = value;
      dirty = true;
    }];
  },
  useRef: (current: unknown) => (next().value ??= { current }),
  useCallback: (f: unknown, deps: unknown[]) => {
    const cell = next();
    if (changed(cell, deps)) cell.value = f;
    return cell.value;
  },
  useEffect: (run: () => unknown, deps: unknown[]) => {
    const cell = next();
    if (!changed(cell, deps)) return;
    effects.push(() => {
      if (typeof cell.cleanup === 'function') cell.cleanup();
      cell.cleanup = run();
    });
  },
  useId: () => 'id',
}));

import { Connection, KeyField } from '../entrypoints/options/Connection';
import { changeSettings, loadSettings, locked, SETUP_CHANGED, updateSettings } from '../src/core/storage';
import type { ProviderConfig, Request } from '../src/core/types';
import { isStored } from '../src/pages/connection';
import { useSettings } from '../src/pages/hooks';

let stored: Record<string, any> = {};
/** Every model list asked for, and whether the worker passed it on to the provider. */
let asked: { provider: ProviderConfig; passed: boolean }[] = [];
let onChanged: ((changes: object, area: string) => void)[] = [];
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
vi.stubGlobal('window', Object.assign(globalThis, { addEventListener: () => {}, removeEventListener: () => {} }));
vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {} });
vi.stubGlobal('chrome', {
  permissions: { contains: async () => true },
  runtime: {
    sendMessage: async (req: Request) => {
      if (req.type !== 'models') return { ok: true, data: null };
      const passed = await locked(() => isStored(req.provider));
      asked.push({ provider: req.provider, passed });
      return passed ? { ok: true, data: ['listed'] } : { ok: false, error: SETUP_CHANGED };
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

let shown: Node[] = [];
function render() {
  do {
    [at, dirty, effects] = [0, false, []];
    const { settings, update } = useSettings();
    shown = settings ? [...nodes(Connection({ settings, update }))] : [];
    effects.forEach((run) => run());
  } while (dirty);
}
/** Lets `ms` pass, with the page kept up to date as it goes. */
async function pass(ms: number) {
  for (let t = 0; t < ms; t += 10) {
    await vi.advanceTimersByTimeAsync(10);
    if (dirty) render();
  }
}
const type = (match: (n: Node) => boolean, value: string) => {
  const { props } = shown.find(match)!;
  if (props!.onChange) props!.onChange(value);
  else props!.onInput({ currentTarget: { value } });
  render();
};
const key = (n: Node) => n.type === KeyField;
const model = (n: Node) => n.props?.id === 'id-model';
const listed = () => shown.filter((n) => n.type === 'option').map((n) => n.props!.value);

const provider: ProviderConfig = { kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'one', apiKey: 'made-up-one' };
const open = async (p: ProviderConfig) => {
  await updateSettings({ provider: p });
  render();
  await pass(100);
};

beforeEach(() => {
  vi.useFakeTimers();
  [stored, asked, onChanged, cells] = [{}, [], [], []];
});
afterEach(() => void vi.useRealTimers());

describe('the model list', () => {
  // The list used to be asked for 600 ms after the key, with the first change saved by then, or not yet.
  it.each([[100, 'saved'], [300, 'still to be saved']])('loads when the model is changed %i ms after the key, %s as it asks', async (ms) => {
    await open({ ...provider, apiKey: undefined });
    type(key, 'made-up-typed');
    await pass(ms);
    type(model, 'two');
    await pass(2000);
    expect(asked).toEqual([{ provider: { ...provider, apiKey: 'made-up-typed', model: 'two' }, passed: true }]);
    expect(listed()).toEqual(['listed']);
  });

  it('loads when saving changes the model that was typed', async () => {
    await open({ ...provider, apiKey: undefined });
    type(key, 'made-up-typed');
    await pass(100);
    type(model, 'gpt-5-mini');
    await pass(2000);
    expect(asked).toEqual([{ provider: { ...provider, apiKey: 'made-up-typed', model: 'gpt-6-luna' }, passed: true }]);
    expect(listed()).toEqual(['listed']);
  });

  it('loads for the stored setup while a change is still to be saved', async () => {
    await open(provider);
    await pass(400);
    type(model, 'two');
    await pass(2000);
    expect(asked).toEqual([{ provider, passed: true }]);
    expect(listed()).toEqual(['listed']);
  });

  it('asks once, however often the model or anything else changes afterwards', async () => {
    await open(provider);
    await pass(1000);
    for (const name of ['t', 'tw', 'two']) {
      type(model, name);
      await pass(1000);
    }
    await changeSettings(await loadSettings(), { dialect: 'british' });
    await pass(1000);
    expect(asked).toHaveLength(1);
    expect(listed()).toEqual(['listed']);
  });

  it('asks again for a new key, and is emptied with it', async () => {
    await open(provider);
    await pass(1000);
    type(key, 'made-up-two');
    await pass(2000);
    expect(asked.map((a) => [a.provider.apiKey, a.passed])).toEqual([['made-up-one', true], ['made-up-two', true]]);
    type(key, '');
    await pass(2000);
    expect(asked).toHaveLength(2);
    expect(listed()).toEqual([]);
  });
});
