/*
  The toolbar button's per-tab state, driven through the worker with Chrome's APIs
  mocked. The title says what the button shows: 'grammarfree', 'grammarfree is
  paused', 'grammarfree is paused on <host>' or 'grammarfree is off on <host>'. The badge
  says '||' while paused and 'off' while switched off, and is empty otherwise.
*/
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, eraseAll, SETTINGS_VERSION, SETUP_CHANGED } from '../src/core/storage';
import type { ProviderConfig, Request, Settings } from '../src/core/types';

type Listener = (...args: any[]) => unknown;
const hooks = () => {
  const fns: Listener[] = [];
  return { fns, addListener: (f: Listener) => void fns.push(f), removeListener: () => {} };
};

let accessLevel: string | undefined;
const local: Record<string, unknown> = {};
const session: Record<string, unknown> = {};
const titles = new Map<number | 'default', string>();
const badges = new Map<number | 'default', string>();
const tabs = new Map<number, string | undefined>();
let gate: Promise<void> | null = null;
const tick = () => new Promise((r) => setTimeout(r, 0));

const onChanged = hooks();
const onMessage = hooks();
const onUpdated = hooks();
const onRemoved = hooks();
const onAlarm = hooks();
const onActivated = hooks();
const alarms = new Map<string, number>();

/** Each change to the header rule, with how many message listeners there were at the time. */
const ruleUpdates: object[] = [];
/** Runs while an AI request waits to go out. */
let beforeSending: (() => Promise<unknown>) | undefined;

const chromeMock = {
  declarativeNetRequest: { updateSessionRules: async (update: { addRules?: unknown[] }) => {
    ruleUpdates.push({ ...update, listeners: onMessage.fns.length });
    if (update.addRules?.length) await beforeSending?.();
  } },
  action: {
    // A paint can be held at its first step, so a test can act while it is in flight.
    setIcon: async () => {
      if (gate) await gate;
    },
    setBadgeText: async ({ tabId, text }: { tabId?: number; text: string }) => {
      if (tabId !== undefined && !tabs.has(tabId)) throw new Error('No tab');
      badges.set(tabId ?? 'default', text);
    },
    setBadgeBackgroundColor: async () => {},
    setBadgeTextColor: async () => {},
    setTitle: async ({ tabId, title }: { tabId?: number; title: string }) => {
      if (tabId !== undefined && !tabs.has(tabId)) throw new Error('No tab');
      titles.set(tabId ?? 'default', title);
    },
  },
  storage: {
    local: {
      setAccessLevel: async (opts: { accessLevel: string }) => { accessLevel = opts.accessLevel; },
      get: async (k: string | null) => structuredClone(k === null ? local : { [k]: local[k] }),
      set: async (o: Record<string, unknown>) => {
        Object.assign(local, structuredClone(o));
        const changes = Object.fromEntries(Object.keys(o).map((k) => [k, { newValue: o[k] }]));
        onChanged.fns.forEach((f) => f(changes, 'local'));
      },
      clear: async () => {
        const changes = Object.fromEntries(Object.entries(local).map(([k, oldValue]) => [k, { oldValue }]));
        for (const k of Object.keys(local)) delete local[k];
        onChanged.fns.forEach((f) => f(changes, 'local'));
      },
    },
    session: {
      get: async () => ({ ...session }),
      set: async (o: Record<string, unknown>) => void Object.assign(session, o),
      remove: async (k: string) => void delete session[k],
    },
    onChanged,
  },
  tabs: {
    query: async () => [...tabs.keys()].map(id => ({ id })),
    sendMessage: vi.fn(async () => {}),
    get: async (id: number) => {
      if (!tabs.has(id)) throw new Error('No tab');
      return { id, url: tabs.get(id) };
    },
    onUpdated,
    onRemoved,
    onActivated,
    create: async () => {},
  },
  runtime: { id: 'extension', onInstalled: hooks(), onStartup: hooks(), onMessage, getURL: (p: string) => `chrome-extension://extension${p}` },
  commands: { onCommand: hooks(), getAll: vi.fn(async () => [{ name: 'check-page', shortcut: 'Alt+Shift+K' }]) },
  alarms: {
    create: async (name: string, { when }: { when: number }) => void alarms.set(name, when),
    clear: async (name: string) => alarms.delete(name),
    onAlarm,
  },
};

class FakeCanvas {
  getContext() {
    return new Proxy({}, { get: (_, k) => (k === 'getImageData' ? () => ({}) : () => {}), set: () => true });
  }
}

const send = (req: Request, sender: chrome.runtime.MessageSender) =>
  new Promise((resolve) => onMessage.fns[0]!(req, { id: 'extension', url: 'chrome-extension://extension/popup.html', ...sender }, resolve));
const settle = async () => {
  for (let i = 0; i < 20; i++) await tick();
};
const saveSettings = (patch: Partial<Settings>) =>
  chromeMock.storage.local.set({ settings: { ...((local.settings as Settings) ?? DEFAULT_SETTINGS), ...patch } });

beforeAll(async () => {
  Object.assign(globalThis, {
    chrome: chromeMock,
    OffscreenCanvas: FakeCanvas,
    Path2D: class {},
    defineBackground: (main: () => void) => main(),
  });
  await import('../entrypoints/background');
});

it('takes away a header rule left by a worker Chrome stopped, before any message can start a request', () => {
  expect(ruleUpdates).toEqual([{ removeRuleIds: [1], addRules: [], listeners: 0 }]);
});

it('takes a header rule away when its alarm fires', async () => {
  alarms.set('closable', 0);
  const before = ruleUpdates.length;
  onAlarm.fns.forEach((f) => f({ name: 'closable' }));
  await settle();
  expect(ruleUpdates.slice(before)).toMatchObject([{ removeRuleIds: [1], addRules: [] }]);
  expect(alarms.has('closable')).toBe(false);
});

describe('toolbar button', () => {
  it('a page reports for its own tab, and its frames do not', async () => {
    tabs.set(1, 'https://docs.example/');
    await saveSettings({ enabled: true, disabledSites: ['docs.example'] });
    await settle();
    await send({ type: 'paint-button' }, { tab: { id: 1 } as chrome.tabs.Tab, frameId: 3, url: 'https://ads.example/' });
    expect(titles.get(1)).toBeUndefined();
    await send({ type: 'paint-button' }, { tab: { id: 1 } as chrome.tabs.Tab, frameId: 0, url: 'https://docs.example/' });
    expect(titles.get(1)).toBe('grammarfree is off on docs.example');
  });

  it('keeps a tab the popup painted in step with a change made while it paints', async () => {
    tabs.set(2, 'https://mail.example/');
    await saveSettings({ enabled: true, disabledSites: [] });
    await settle();
    let open!: () => void;
    gate = new Promise((r) => (open = r));
    const painting = send({ type: 'paint-button', tabId: 2, url: 'https://mail.example/' }, {});
    await tick();
    await saveSettings({ enabled: false });
    gate = null;
    open();
    await painting;
    await settle();
    expect(titles.get(2)).toBe('grammarfree is paused');
    expect(titles.get('default')).toBe('grammarfree is paused');
  });

  it('forgets a tab that navigated while the popup painted it', async () => {
    tabs.set(3, 'https://old.example/');
    await saveSettings({ enabled: true, disabledSites: ['old.example'] });
    await settle();
    let open!: () => void;
    gate = new Promise((r) => (open = r));
    // Another paint holds the queue while the tab moves to a new site.
    const earlier = send({ type: 'paint-button' }, { tab: { id: 1 } as chrome.tabs.Tab, frameId: 0, url: 'https://docs.example/' });
    const popup = send({ type: 'paint-button', tabId: 3, url: 'https://old.example/' }, {});
    await tick();
    tabs.set(3, undefined); // the click's access ends when the tab navigates
    onUpdated.fns.forEach((f) => f(3, { status: 'loading' }));
    gate = null;
    open();
    await Promise.all([earlier, popup]);
    tabs.set(3, 'https://new.example/');
    await send({ type: 'paint-button' }, { tab: { id: 3 } as chrome.tabs.Tab, frameId: 0, url: 'https://new.example/private?query=sensitive' });
    await saveSettings({ buddy: { color: 'sky', motion: 'lively' } });
    await settle();
    // The old address the popup painted is gone; the page's own report is what stays.
    expect(session['painted:3']).toBe('new.example');
    expect(titles.get(3)).toBe('grammarfree');
  });

  it('stops repainting a closed tab', async () => {
    tabs.set(4, 'https://closed.example/');
    await send({ type: 'paint-button', tabId: 4, url: 'https://closed.example/' }, {});
    expect(session['painted:4']).toBe('closed.example');
    tabs.delete(4);
    await saveSettings({ enabled: true });
    await settle();
    expect(session['painted:4']).toBeUndefined();
  });

  it('sleeps on a paused site and wakes when the pause ends', async () => {
    tabs.set(5, 'https://paused.example/');
    const until = Date.now() + 60_000;
    await saveSettings({ enabled: true, disabledSites: [], sitePauses: { 'paused.example': until } });
    await settle();
    await send({ type: 'paint-button' }, { tab: { id: 5 } as chrome.tabs.Tab, frameId: 0, url: 'https://paused.example/' });
    expect(titles.get(5)).toBe('grammarfree is paused on paused.example');
    expect(badges.get(5)).toBe('||');
    expect(alarms.get('wake')).toBeGreaterThan(until);
    // The pause ends: the alarm repaints, and with nothing left to wait for, clears itself.
    await saveSettings({ sitePauses: {} });
    await settle();
    expect(alarms.has('wake')).toBe(false);
  });

  it('a page pauses its site or switches it off for good', async () => {
    await saveSettings({ enabled: true, disabledSites: [], sitePauses: {} });
    const until = Date.now() + 3_600_000;
    await send({ type: 'pause-site', host: 'a.example', until }, {});
    await send({ type: 'pause-site', host: 'b.example', until: 'forever' }, {});
    const s = local.settings as Settings;
    expect(s.sitePauses['a.example']).toBe(until);
    expect(s.disabledSites).toContain('b.example');
  });

  it('quick settings from a page change only the fields they may', async () => {
    await saveSettings({ enabled: true, showBuddy: true, dialect: 'american' });
    const patch = { showBuddy: false, dialect: 'british', enabled: false } as unknown as Extract<Request, { type: 'quick-set' }>['patch'];
    await send({ type: 'quick-set', patch }, {});
    const s = local.settings as Settings;
    expect(s.showBuddy).toBe(false);
    expect(s.dialect).toBe('british');
    expect(s.enabled).toBe(true);
  });

  it('badges a tab on a site switched off, and clears it when switched back on', async () => {
    tabs.set(6, 'https://badge.example/');
    await saveSettings({ enabled: true, sitePauses: {}, disabledSites: ['badge.example'] });
    await settle();
    await send({ type: 'paint-button' }, { tab: { id: 6 } as chrome.tabs.Tab, frameId: 0, url: 'https://badge.example/' });
    expect(badges.get(6)).toBe('off');
    expect(badges.get('default')).toBe('');
    await saveSettings({ disabledSites: [] });
    await settle();
    expect(badges.get(6)).toBe('');
  });

  it('badges every tab, and the default button, while paused, and clears them on resume', async () => {
    tabs.set(7, 'https://other.example/');
    await saveSettings({ enabled: true, disabledSites: [], sitePauses: {}, pausedUntil: null });
    await settle();
    await send({ type: 'paint-button' }, { tab: { id: 7 } as chrome.tabs.Tab, frameId: 0, url: 'https://other.example/' });
    expect(badges.get(7)).toBe('');
    await saveSettings({ enabled: false });
    await settle();
    expect(badges.get(7)).toBe('||');
    expect(badges.get('default')).toBe('||');
    await saveSettings({ enabled: true });
    await settle();
    expect(badges.get(7)).toBe('');
    expect(badges.get('default')).toBe('');
  });

  it('keeps no site of a painted tab after an erase, and still repaints the tab', async () => {
    tabs.set(9, 'https://erased.example/');
    await saveSettings({ enabled: true, sitePauses: {}, disabledSites: ['erased.example'] });
    await settle();
    await send({ type: 'paint-button' }, { tab: { id: 9 } as chrome.tabs.Tab, frameId: 0, url: 'https://erased.example/' });
    expect(badges.get(9)).toBe('off');
    await eraseAll();
    await settle();
    expect(JSON.stringify(session)).not.toContain('.example');
    expect(local).toEqual({ settings: { version: SETTINGS_VERSION, erased: expect.any(String) } });
    expect(badges.get(9)).toBe('');
    await saveSettings({ enabled: false });
    await settle();
    expect(badges.get(9)).toBe('||');
    await saveSettings({ enabled: true });
    await settle();
  });

  it('repaints a tab as it is switched to, when a pause ended while it sat in the background', async () => {
    tabs.set(8, 'https://tab.example/');
    await saveSettings({ enabled: true, disabledSites: [], sitePauses: {}, pausedUntil: null });
    await settle();
    await send({ type: 'paint-button' }, { tab: { id: 8 } as chrome.tabs.Tab, frameId: 0, url: 'https://tab.example/' });
    badges.set(8, '||'); // stale
    onActivated.fns.forEach((f) => f({ tabId: 8 }));
    await settle();
    expect(badges.get(8)).toBe('');
  });
});

describe('worker operation permissions', () => {
  const page = { tab: { id: 8 } as chrome.tabs.Tab, url: 'https://docs.example/edit' };

  it('rejects unknown, privileged, and cross-site operations', async () => {
    for (const request of [{ type: 'unknown' }, { type: 'test' }, { type: 'models' },
      { type: 'chatgpt-status' }, { type: 'pause-site', host: 'other.example', until: 'forever' }]) {
      expect(await send(request as Request, page)).toMatchObject({ ok: false });
    }
  });

  it('tests the stored provider only when the page names exactly that one', async () => {
    const stored: ProviderConfig = { kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'made-up', apiKey: 'fixture-key' };
    await saveSettings({ provider: stored, savedProviders: {}, fallbackProviders: [] });
    const fetched = vi.fn(async (..._: unknown[]) => new Response('{}', { status: 400 }));
    vi.stubGlobal('fetch', fetched);
    const ask = (provider?: unknown) => send({ type: 'test', provider } as Request, {} as chrome.runtime.MessageSender);
    for (const seen of [undefined, null, 'gemini', [], {}, { ...stored, apiKey: 'older-key' }, { ...stored, kind: 'anthropic' }, { ...stored, baseUrl: 'https://else.example' }, { ...stored, model: 'else' }]) {
      expect(await ask(seen)).toEqual({ ok: false, error: SETUP_CHANGED });
    }
    expect(fetched).not.toHaveBeenCalled();
    expect(await ask(stored)).toMatchObject({ ok: false, error: expect.not.stringContaining(SETUP_CHANGED) });
    expect(fetched).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  describe('an AI setup that is erased or replaced while its request is on the way', () => {
    const openai: ProviderConfig = { kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'made-up', apiKey: 'fixture-key' };
    const gemini: ProviderConfig = { kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'made-up', apiKey: 'fixture-backup' };
    const replace = () => saveSettings({ provider: { ...openai, apiKey: 'newer-key' } });
    const fetched = vi.fn();
    const ask = (req: unknown) => send(req as Request, {} as chrome.runtime.MessageSender);
    beforeEach(async () => {
      await saveSettings({ enabled: true, provider: openai, savedProviders: { gemini }, fallbackProviders: ['gemini'] });
      fetched.mockReset().mockImplementation(async () => new Response('{}', { status: 400 }));
      vi.stubGlobal('fetch', fetched);
    });
    afterEach(() => {
      beforeSending = undefined;
      vi.unstubAllGlobals();
    });

    it.each([['erased', eraseAll], ['replaced', replace]])('is not tested when it is %s before the request goes out', async (_, change) => {
      beforeSending = change;
      expect(await ask({ type: 'test', provider: openai })).toMatchObject({ ok: false, error: SETUP_CHANGED });
      expect(fetched).not.toHaveBeenCalled();
    });

    it.each([['erased', eraseAll], ['replaced', replace]])('is not asked again after a refusal when it is %s meanwhile', async (_, change) => {
      fetched.mockImplementation(async () => {
        await change();
        return new Response('{}', { status: 400 });
      });
      expect(await ask({ type: 'test', provider: openai })).toMatchObject({ ok: false, error: SETUP_CHANGED });
      expect(fetched).toHaveBeenCalledTimes(1);
    });

    it('sends nothing more for a rewrite once erased, to a backup either', async () => {
      fetched.mockImplementation(async () => {
        await eraseAll();
        return new Response('{}', { status: 400 });
      });
      expect(await ask({ type: 'rewrite', text: 'Made up.', mode: 'improve' })).toMatchObject({ ok: false });
      expect(fetched).toHaveBeenCalledTimes(1);
    });

    it('lists models for the stored setup only', async () => {
      fetched.mockImplementation(async () => new Response('{"data":[{"id":"one"}]}'));
      expect(await ask({ type: 'models', provider: openai })).toEqual({ ok: true, data: ['one'] });
      for (const change of [replace, eraseAll]) {
        await change();
        expect(await ask({ type: 'models', provider: openai })).toMatchObject({ ok: false, error: SETUP_CHANGED });
      }
      expect(fetched).toHaveBeenCalledTimes(1);
    });
  });

  it('exposes only the current site preferences and opaque provider identity', async () => {
    await saveSettings({
      provider: { kind: 'openai-compatible', apiKey: 'fixture-key', baseUrl: 'https://private.test', account: 'fixture-account' },
      savedProviders: { gemini: { kind: 'gemini', apiKey: 'previous-key' } },
      disabledSites: ['other.example'], sitePauses: {}, dictionary: ['grammarfree'],
    });
    const response = await send({ type: 'get-content-settings' }, page);
    expect(response).toMatchObject({ ok: true, data: { configured: true, dictionary: ['grammarfree'], disabledSites: [], providerRevision: expect.any(String) } });
    expect(JSON.stringify(response)).not.toMatch(/fixture-key|private\.test|fixture-account|previous-key|other\.example|savedProviders/);
  });
});

it('restricts local storage and sends tabs a settings-change notification', async () => {
  expect(accessLevel).toBe('TRUSTED_CONTEXTS');
  tabs.set(12, 'https://page.example/');
  await saveSettings({ showBuddy: false });
  await settle();
  expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(12, { type: 'gf:settings-changed' });
});

it('sign-out cancels model discovery and prevents a late sign-in from selecting ChatGPT', async () => {
  const flow = await import('../src/core/chatgpt/flow');
  const inference = await import('../src/core/chatgpt/inference');
  vi.spyOn(flow, 'signIn').mockResolvedValue({ signedIn: true, planEnabled: true });
  let started!: () => void;
  const listing = new Promise<void>(resolve => { started = resolve; });
  vi.spyOn(inference, 'listChatGptModels').mockImplementation(deps => new Promise((_resolve, reject) => {
    deps!.signal!.addEventListener('abort', () => reject(deps!.signal!.reason));
    started();
  }));
  try {
    const login = send({ type: 'chatgpt-sign-in' }, {});
    await listing;
    expect(await send({ type: 'chatgpt-sign-out' }, {})).toMatchObject({ ok: true });
    expect(await login).toMatchObject({ ok: false });
    expect((local.settings as Settings).provider.kind).not.toBe('chatgpt');
  } finally {
    vi.restoreAllMocks();
  }
});
