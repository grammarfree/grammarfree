import { send } from '../core/storage';
import type { Request, Response } from '../core/types';

/*
  What a content script does about the worker going away: Chrome stops it when idle, after an update
  or in a crash, and a content script can't write extension storage itself.
*/

/** Requests that are safe to handle twice: a read, and saves that set a value. Never a stat, a report or an AI request. */
type Repeatable = Extract<Request, { type: 'get-content-settings' | 'add-word' | 'turn-on-ai' | 'site-style' | 'quick-set' }>;

/** send, once more if the worker stopped before answering. */
export async function sendAgain<R extends Repeatable>(req: R): Promise<Response<R>> {
  const res = await send(req);
  return !res.ok && res.code === 'no-answer' ? send(req) : res;
}

/** Chrome stops an idle worker after 30 seconds, so ping well inside that. */
export const PING_EVERY = 20_000;

let timer: ReturnType<typeof setInterval> | undefined;
const ping = () => void send({ type: 'stay-awake' });

/**
 * Keeps the worker running while `wanted`: while something that saves a change is on screen. A message
 * to a sleeping worker is dropped if its page closes before the worker has started, so the worker has
 * to be up before the click.
 */
export function keepWorkerAwake(wanted: boolean) {
  if (!wanted) {
    clearInterval(timer);
    timer = undefined;
  } else if (timer === undefined) {
    ping();
    timer = setInterval(ping, PING_EVERY);
  }
}
