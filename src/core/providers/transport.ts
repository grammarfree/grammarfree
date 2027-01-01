export class ProviderError extends Error {
  get code() {
    if (this.status === 429) return 'rate-limit';
    if (this.status === 401 || this.status === 403) return 'unauthorized';
    return 'provider-error';
  }
  constructor(message: string, readonly status?: number, readonly retryAfterSec?: number) {
    super(message);
  }
}

/** How long any provider gets to answer. */
export const DEADLINE_MS = 60_000;

/** `work`, or the signal's reason as soon as it aborts, even if `work` never settles. */
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** `closable`'s rule. Session rules live in memory, and Chrome drops them when it restarts. */
const CLOSABLE_RULE = 1;
/** Set while the rule may be there, to start the worker again if Chrome stops it mid-request. */
export const CLOSABLE_ALARM = 'closable';
/** How long a request waits for the rule before it goes out without it. */
const RULE_WAIT_MS = 1000;
let closing = 0;
/** Counts the rule updates asked for, so that only the latest removal clears the alarm. */
let updates = 0;

/** Chrome applies updates in the order they are called, so a slow one never lands on top of a later one. */
const setClosableRule = async (on: boolean) => {
  // Called before the rule is added. 30 seconds is the shortest every Chrome from 120 allows a packed extension.
  if (on) void chrome.alarms.create(CLOSABLE_ALARM, { periodInMinutes: 0.5 });
  updates++;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [CLOSABLE_RULE],
    addRules: on ? [{
      id: CLOSABLE_RULE,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-grammarfree', operation: 'remove' }] },
      condition: { initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
    }] : [],
  });
};

/**
 * Takes the rule away, then its alarm, unless a request is running. The worker does
 * this after the last request, as it starts, and when the alarm fires. The alarm
 * stays until Chrome has removed the rule, so a removal it refused is tried again.
 */
export const clearClosableRule = async () => {
  if (closing) return;
  try {
    const removal = setClosableRule(false);
    const latest = updates;
    await removal;
    if (latest === updates) await chrome.alarms.clear(CLOSABLE_ALARM);
  } catch {
    // The alarm tries again.
  }
};

/**
 * Runs `work` so that aborting a request it starts also closes the connection.
 * From Chromium 161, a request an extension aborts before the response headers
 * arrive stays open, and the provider keeps working (issue #36). While any
 * extension has a header rule, Chromium gives each new request one more internal
 * link to the extension, and losing that link does close the request. This rule
 * is only there for that: it removes a header nobody sends, from grammarfree's
 * own requests. It is added when a request starts and removed after the last one
 * ends, because it adds a little work to every request in the browser.
 * See docs/decisions/0007-close-cancelled-requests.md.
 */
export async function closable<T>(work: () => Promise<T>): Promise<T> {
  closing++;
  try {
    // Without the rule a cancelled request may stay open, but it still works.
    await Promise.race([setClosableRule(true).catch(() => {}), new Promise((ok) => setTimeout(ok, RULE_WAIT_MS))]);
    return await work();
  } finally {
    closing--;
    void clearClosableRule();
  }
}

export async function requestJson(url: string, init: RequestInit = {}): Promise<any> {
  const timeout = AbortSignal.timeout(DEADLINE_MS);
  const signal = init.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
  const res = await fetch(url, { ...init, signal });
  if (res.status === 429) {
    const body = await res.text();
    const delay = String(/"retryDelay":\s*"(\d+)s"/.exec(body)?.[1] ?? res.headers.get('retry-after') ?? 30);
    const seconds = Number(delay);
    const parsed = Number.isFinite(seconds) ? seconds : Math.ceil((Date.parse(delay) - Date.now()) / 1000);
    const retry = Number.isFinite(parsed) ? Math.max(1, parsed) : 30;
    throw new ProviderError(`Rate limit reached. Checking resumes in about ${retry} seconds.`, 429, retry);
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProviderError('The provider rejected the API key. Check it in grammarfree settings.', res.status);
  }
  if (!res.ok) throw new ProviderError(`${res.status} ${res.statusText}: ${(await res.text()).slice(0, 300)}`, res.status);
  return res.json();
}
