import { beforeAll, describe, expect, it, vi } from 'vitest';

/* What the worker does with the dismissal messages: whose site it is, and incognito. */

let stored: Record<string, unknown> = {};
let listener: (req: unknown, sender: unknown, respond: (r: any) => void) => boolean;
const event = () => ({ addListener: () => {} });

beforeAll(async () => {
  vi.stubGlobal('__GF_DEV_RELOAD__', false);
  vi.stubGlobal('defineBackground', (main: () => void) => main());
  vi.stubGlobal('chrome', {
    runtime: { id: 'gf', getURL: (p: string) => `chrome-extension://gf${p}`, onMessage: { addListener: (l: typeof listener) => { listener = l; } }, onInstalled: event(), onStartup: event() },
    storage: {
      local: {
        get: async (key: string) => ({ [key]: structuredClone(stored[key]) }),
        set: async (items: Record<string, unknown>) => { Object.assign(stored, structuredClone(items)); },
      },
      onChanged: event(),
    },
    tabs: { onUpdated: event(), onRemoved: event(), onActivated: event() },
    alarms: { onAlarm: event() },
    commands: { onCommand: event() },
  });
  await import('../entrypoints/background');
});

const page = (url: string, incognito = false) => ({ id: 'gf', url, frameId: 0, tab: { id: 1, incognito } });
const post = (req: unknown, sender: unknown) => new Promise<any>((respond) => void listener(req, sender, respond));
const marks = [{ key: 'k', sentence: 'Send teh report.' }];
const recalled = async (sender: unknown) => (await post({ type: 'recall', marks }, sender)).data;

describe('dismissal messages', () => {
  it('takes the site from the sender, whatever the message says', async () => {
    stored = {};
    await post({ type: 'remember', marks, host: 'bank.example' }, page('https://mail.example/inbox'));
    expect(await recalled(page('https://mail.example/sent'))).toEqual([true]);
    expect(await recalled(page('https://bank.example/'))).toEqual([false]);
  });

  it('records nothing from an incognito window', async () => {
    stored = {};
    await post({ type: 'remember', marks }, page('https://mail.example/', true));
    expect(stored).toEqual({});
  });
});
