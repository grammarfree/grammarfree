import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepWorkerAwake, PING_EVERY, sendAgain } from '../src/content/worker';
import { send } from '../src/core/storage';

const sendMessage = vi.fn();
const chromeMock: { runtime?: object } = { runtime: { id: 'gf', sendMessage } };
vi.stubGlobal('chrome', chromeMock);

/** How sendMessage looks when the worker stops with the message unanswered: all three were seen in Chromium. */
const GONE = [
  () => Promise.resolve(undefined),
  () => Promise.reject(new Error('A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received')),
  () => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.')),
];
const UPDATED = { ok: false, code: 'updated', error: 'grammarfree was updated. Reload this page to keep checking.' };
const NO_ANSWER = { ok: false, code: 'no-answer', error: 'grammarfree stopped before it could answer. Try again.' };

beforeEach(() => { sendMessage.mockReset(); });

describe('send', () => {
  it.each(GONE)('returns a failure a person can read when the worker stops first (%#)', async (gone) => {
    sendMessage.mockImplementationOnce(gone);
    await expect(send({ type: 'turn-on-ai' })).resolves.toEqual(NO_ANSWER);
  });

  it('passes an answer through, and keeps the words for other failures', async () => {
    sendMessage.mockResolvedValueOnce({ ok: false, error: 'No key.' });
    await expect(send({ type: 'test', provider: { kind: 'gemini' } })).resolves.toEqual({ ok: false, error: 'No key.' });
    sendMessage.mockRejectedValueOnce(new Error('Extension context invalidated.'));
    await expect(send({ type: 'test', provider: { kind: 'gemini' } })).resolves.toEqual(UPDATED);
    sendMessage.mockRejectedValueOnce(new Error('Something else.'));
    await expect(send({ type: 'test', provider: { kind: 'gemini' } })).resolves.toEqual({ ok: false, error: 'Error: Something else.' });
  });

  it.each([
    ['missing', { value: undefined }],
    ['throwing', { get: () => { throw new Error('No such extension.'); } }],
  ])('says grammarfree was updated when chrome.runtime is %s', async (_how, runtime) => {
    const real = Object.getOwnPropertyDescriptor(chromeMock, 'runtime')!;
    Object.defineProperty(chromeMock, 'runtime', { ...runtime, configurable: true });
    try {
      await expect(send({ type: 'turn-on-ai' })).resolves.toEqual(UPDATED);
    } finally {
      Object.defineProperty(chromeMock, 'runtime', real);
    }
  });
});

describe('sendAgain', () => {
  it('sends once more, and only once, when no answer came', async () => {
    sendMessage.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ok: true, data: null });
    await expect(sendAgain({ type: 'add-word', word: 'qwzzk' })).resolves.toEqual({ ok: true, data: null });
    expect(sendMessage).toHaveBeenCalledTimes(2);

    sendMessage.mockReset().mockResolvedValue(undefined);
    await expect(sendAgain({ type: 'turn-on-ai' })).resolves.toEqual(NO_ANSWER);
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a request the worker answered, even with a failure', async () => {
    sendMessage.mockResolvedValue({ ok: false, error: 'Full.' });
    await sendAgain({ type: 'turn-on-ai' });
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});

describe('keepWorkerAwake', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sendMessage.mockResolvedValue({ ok: true, data: null });
  });
  afterEach(() => {
    keepWorkerAwake(false);
    vi.useRealTimers();
  });

  it('pings at once and then inside Chrome\'s 30 idle seconds, until no longer wanted', () => {
    expect(PING_EVERY).toBeLessThan(30_000);
    keepWorkerAwake(true);
    expect(sendMessage.mock.calls).toEqual([[{ type: 'stay-awake' }]]);
    // Asked again on every frame: no extra pings.
    keepWorkerAwake(true);
    vi.advanceTimersByTime(PING_EVERY * 2);
    expect(sendMessage).toHaveBeenCalledTimes(3);
    keepWorkerAwake(false);
    vi.advanceTimersByTime(PING_EVERY * 5);
    expect(sendMessage).toHaveBeenCalledTimes(3);
  });
});
