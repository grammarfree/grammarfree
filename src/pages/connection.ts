import { PROVIDERS } from '../core/providers';
import { locked, migrateSettings } from '../core/storage';
import type { ProviderConfig } from '../core/types';

/*
  The connection's state at a glance, for the settings page and the popup. The
  last Test connection result is kept in local storage under 'connection', tied
  to the provider, address and model it ran with (never the key), and cleared
  whenever any of them changes.
*/

export type ConnState = 'connected' | 'needs-signin' | 'needs-key' | 'needs-address' | 'error' | 'untested' | 'testing';

export interface LastTest {
  /** What the test ran with: see signature(). */
  sig: string;
  ok: boolean;
  message?: string;
  at: number;
}

const KEY = 'connection';

/** The provider, address and model; whether a key is set, not the key. */
export const signature = (p: ProviderConfig) => [p.kind, p.baseUrl ?? '', p.model ?? '', p.apiKey ? 'key' : '', p.account ? 'account' : ''].join('|');

export const CONN_LABEL: Record<ConnState, string> = {
  connected: 'Connected',
  'needs-signin': 'Sign in needed',
  'needs-key': 'Needs a key',
  'needs-address': 'Needs an address',
  error: 'Not connecting',
  untested: 'Not tested yet',
  testing: 'Testing',
};

/** Missing setup first, then the last test if it still applies. */
export function connState(p: ProviderConfig, last: LastTest | null, testing = false): ConnState {
  const info = PROVIDERS[p.kind];
  if (info.needsSignIn && !p.account) return 'needs-signin';
  if (info.needsKey && !p.apiKey?.trim()) return 'needs-key';
  if (info.baseUrl && !info.needsKey && p.kind !== 'chrome-ai' && !p.baseUrl?.trim()) return 'needs-address';
  if (testing) return 'testing';
  if (!last || last.sig !== signature(p)) return 'untested';
  return last.ok ? 'connected' : 'error';
}

export async function loadLastTest(): Promise<LastTest | null> {
  const { [KEY]: raw } = await chrome.storage.local.get(KEY);
  const t = raw as Partial<LastTest> | undefined;
  return t && typeof t.sig === 'string' && typeof t.ok === 'boolean' && typeof t.at === 'number' ? (t as LastTest) : null;
}

export const sameProvider = (a: ProviderConfig, b: ProviderConfig) =>
  a.kind === b.kind && (a.baseUrl ?? '') === (b.baseUrl ?? '') && (a.apiKey ?? '') === (b.apiKey ?? '') && (a.model ?? '') === (b.model ?? '') && (a.account ?? '') === (b.account ?? '');

/** Whether `p` is the stored setup: not once everything was erased or another one was saved. */
export async function isStored(p: ProviderConfig): Promise<boolean> {
  const { settings } = await chrome.storage.local.get('settings');
  return !!settings && sameProvider(migrateSettings(settings).provider, p);
}

/** What a page says when its setup is no longer the stored one, so a request with it was refused. */
export const SETUP_CHANGED = "Your AI setup was changed in another window. Check what's shown here, then try again.";

/**
 * Saves the result of testing `tested`, unless everything was erased or another provider saved meanwhile.
 * Says whether the result still counts. It takes the settings lock, as erasing does, so an erase can't come in between.
 */
export const saveLastTest = (t: LastTest, tested: ProviderConfig): Promise<boolean> =>
  locked(async () => {
    if (!(await isStored(tested))) return false;
    // Without room to keep it, the result still shows.
    await chrome.storage.local.set({ [KEY]: t }).catch(() => {});
    return true;
  });
export const clearLastTest = () => chrome.storage.local.remove(KEY);
