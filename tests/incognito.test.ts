import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setWasmUrl } from '../src/core/local';
import type { Request, Response } from '../src/core/types';

/*
  The worker keeps no statistics for an incognito tab. These run the real worker
  against a stand-in for chrome and send it the messages a page sends.
*/

type Listener = (req: Request, sender: chrome.runtime.MessageSender, respond: (r: Response<Request>) => void) => boolean;
let onMessage: Listener;
let stored: Record<string, any> = {};
const ID = 'grammarfree';

const event = () => ({ addListener: () => {} });
const pick = (keys: string | string[]) => Object.fromEntries([keys].flat().filter((k) => k in stored).map((k) => [k, structuredClone(stored[k])]));

let tabId = 0;
/** What a page in a fresh tab sends, and the worker's answer. */
function from(incognito: boolean) {
  const tab = { id: ++tabId, incognito } as chrome.tabs.Tab;
  return (req: Request) => new Promise<Response<Request>>((ok) => {
    onMessage(req, { id: ID, url: 'https://mail.example/inbox', frameId: 0, tab }, ok);
  });
}

const today = () => stored.statsStore?.history.at(-1);

beforeAll(async () => {
  vi.stubGlobal('defineBackground', (main: () => void) => main);
  vi.stubGlobal('chrome', {
    runtime: {
      id: ID, getURL: (path: string) => `chrome-extension://${ID}${path}`, onInstalled: event(), onStartup: event(),
      onMessage: { addListener: (f: Listener) => { onMessage = f; } },
    },
    storage: {
      local: { get: async (keys: string | string[]) => pick(keys), set: async (items: object) => { Object.assign(stored, structuredClone(items)); } },
      onChanged: event(),
    },
    tabs: { onUpdated: event(), onRemoved: event(), onActivated: event() },
    alarms: { onAlarm: event() },
    commands: { onCommand: event() },
  });
  __setWasmUrl(new URL('../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm', import.meta.url).href);
  const { default: start } = await import('../entrypoints/background');
  (start as unknown as () => void)();
});

beforeEach(() => {
  stored = { settings: { provider: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'test', model: 'stand-in' } } };
  // The AI provider finds nothing to change.
  vi.stubGlobal('fetch', vi.fn(async () => globalThis.Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"suggestions":[]}' } }] })));
});
afterAll(() => { vi.unstubAllGlobals(); });

/** Everything a page sends that counts: a check on the device, an AI check, a fix taken and a word dismissed. */
async function write(send: ReturnType<typeof from>, name: string) {
  const text = `Please recieve this for ${name} tomorrow.`;
  const answers = [
    await send({ type: 'lint', text, fieldId: 1, revision: 1 }),
    await send({ type: 'check', text, fieldId: 1 }),
    await send({ type: 'accepted', category: 'correctness' }),
    await send({ type: 'dismissed', category: 'correctness', word: name }),
  ];
  // The check counts are written without waiting for them.
  await new Promise((ok) => setTimeout(ok, 50));
  return answers;
}

describe('statistics and incognito', () => {
  it('counts checks, fixes and dismissed words from an ordinary tab', async () => {
    const answers = await write(from(false), 'Zorblatt');
    expect(answers.every((a) => a.ok)).toBe(true);
    expect(fetch).toHaveBeenCalled();
    expect(today()).toMatchObject({ checks: 2, accepted: 1, dismissed: 1 });
    expect(stored.stats).toMatchObject({ checks: 2, accepted: 1 });
    expect(stored.statsStore.learning.dismissedWords).toEqual({ Zorblatt: 1 });
  });

  it('checks an incognito tab the same way but writes nothing', async () => {
    const before = structuredClone(stored);
    const answers = await write(from(true), 'Quexley');
    expect(answers.every((a) => a.ok)).toBe(true);
    expect((answers[0] as { data: { original: string }[] }).data.map((s) => s.original)).toContain('recieve');
    expect(fetch).toHaveBeenCalled();
    expect(stored).toEqual(before);
  });

  it('leaves what an ordinary tab recorded as it was', async () => {
    await write(from(false), 'Vandermool');
    const before = structuredClone(stored);
    await write(from(true), 'Vandermool');
    expect(stored).toEqual(before);
  });

  it('still saves what the user asks to save: a report and a dictionary word', async () => {
    const send = from(true);
    const report = { host: 'mail.example', category: 'correctness' as const, source: 'local' as const, title: 'Spelling', original: 'Quexley', replacement: 'Quigley', context: 'Ask Quexley.' };
    await send({ type: 'report', report });
    await send({ type: 'add-word', word: 'Quexley' });
    expect(stored.reports).toMatchObject([report]);
    expect(stored.settings.dictionary).toEqual(['Quexley']);
    expect(stored.statsStore).toBeUndefined();
  });
});
