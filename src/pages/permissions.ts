import { LOOPBACK } from '../core/providers';

/** Asks Chrome for access to the provider's host. Call it first in a click handler; it needs the user gesture. */
export async function ensureOrigin(baseUrl?: string): Promise<{ ok: true } | { ok: false; host: string }> {
  if (!baseUrl) return { ok: true };
  const url = new URL(baseUrl);
  if (LOOPBACK.includes(url.hostname)) return { ok: true };
  const granted = await chrome.permissions.request({ origins: [url.origin + '/*'] });
  return granted ? { ok: true } : { ok: false, host: url.hostname };
}
