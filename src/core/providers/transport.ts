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

export async function requestJson(url: string, init: RequestInit = {}): Promise<any> {
  const timeout = AbortSignal.timeout(60_000);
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
