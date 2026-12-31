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

/** Holds `closable`'s rule. Session rules live in memory, and Chrome drops them when it restarts. */
const CLOSABLE_RULE = 1;
let closing = 0;

const setClosableRule = async (on: boolean) => {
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
 * Runs `work` so that aborting a request it starts also closes the connection.
 * From Chromium 161, a request an extension aborts before the response headers
 * arrive stays open, and the provider keeps working (issue #36). While any
 * extension has a header rule, Chromium gives each new request one more internal
 * link to the extension, and losing that one does close it. This rule is only there for that: it removes a
 * header nobody sends, from grammarfree's own requests. It goes away after the
 * last request, because it adds a little work to every request in the browser.
 * See docs/decisions/0007-close-cancelled-requests.md.
 */
export async function closable<T>(work: () => Promise<T>): Promise<T> {
  closing++;
  try {
    // Without the rule a cancelled request may stay open, but it still works.
    await setClosableRule(true).catch(() => {});
    return await work();
  } finally {
    if (!--closing) void setClosableRule(false).catch(() => {});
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
