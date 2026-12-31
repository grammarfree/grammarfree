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

const rateLimited = (seconds: number) => new ProviderError(`Rate limit reached. Checking resumes in about ${seconds} seconds.`, 429, seconds);

async function request(url: string, init: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(DEADLINE_MS);
  const signal = init.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
  const res = await fetch(url, { ...init, signal });
  if (res.status === 429) {
    const body = await res.text();
    const delay = String(/"retryDelay":\s*"(\d+)s"/.exec(body)?.[1] ?? res.headers.get('retry-after') ?? 30);
    const seconds = Number(delay);
    const parsed = Number.isFinite(seconds) ? seconds : Math.ceil((Date.parse(delay) - Date.now()) / 1000);
    const retry = Number.isFinite(parsed) ? Math.max(1, parsed) : 30;
    throw rateLimited(retry);
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProviderError('The provider rejected the API key. Check it in grammarfree settings.', res.status);
  }
  if (!res.ok) throw new ProviderError(`${res.status} ${res.statusText}: ${(await res.text()).slice(0, 300)}`, res.status);
  return res;
}

export const requestJson = async (url: string, init: RequestInit = {}): Promise<any> => (await request(url, init)).json();

export interface Reply {
  /** The parts of a streamed reply in order, or the one object of a plain reply. */
  parts: any[];
  /** The server marked the end itself: a plain reply, or a stream closed with [DONE]. */
  ended: boolean;
}

/**
 * A reply that was asked for as a stream. It is still read to the end before
 * anything uses it. Streaming is for cancelling: from Chromium 161, a request
 * an extension cancels before the response headers arrive stays open, and the
 * provider keeps working (issue #36). A stream sends its headers early.
 */
export async function requestReply(url: string, init: RequestInit): Promise<Reply> {
  const reply = parseReply(await (await request(url, init)).text());
  for (const { error } of reply.parts) {
    if (!error) continue;
    // The status was already sent as 200, so a failure on the way comes as a part.
    if (error.code === 429 || /rate_limit/.test(`${error.type} ${error.code}`)) throw rateLimited(30);
    const message = typeof error === 'string' ? error : error.message ?? JSON.stringify(error);
    throw new ProviderError(`The provider stopped with an error: ${String(message).slice(0, 300)}`, typeof error.code === 'number' ? error.code : undefined);
  }
  return reply;
}

/** Reads server-sent events, one JSON object per line (Ollama), or plain JSON from a server that ignores `stream`. */
export function parseReply(text: string): Reply {
  let whole: any;
  try {
    whole = JSON.parse(text);
  } catch {}
  // An array is Gemini's stream without alt=sse. Ollama's first line alone is
  // JSON too, and says that more was to come. Neither shows that it is whole.
  if (whole && typeof whole === 'object') return { parts: [whole].flat(), ended: !Array.isArray(whole) && whole.done !== false };
  const chunks = /^(data|event|id|retry)?:/m.test(text)
    ? text.split(/\r?\n\r?\n/).map((block) => block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n').trim())
    : text.split('\n').map((l) => l.trim());
  const data = chunks.filter(Boolean);
  try {
    // Object() keeps a stray null or number from failing the readers.
    return { parts: data.filter((d) => d !== '[DONE]').map((d) => Object(JSON.parse(d))), ended: data.includes('[DONE]') };
  } catch {
    throw new ProviderError('The provider sent a reply that was cut off or unreadable. Try again.');
  }
}
