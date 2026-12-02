import type { ProviderConfig, Settings } from '../types';
import { DEFAULT_CHATGPT_MODEL } from './inference';

/** What the provider's `account` says when the sign-in has no email. */
export const GENERIC_ACCOUNT = 'ChatGPT account';

/** Switches to ChatGPT, keeping the provider in use now in savedProviders. */
export function useChatGpt(s: Settings, email: string | undefined, model?: string): Partial<Settings> {
  const prev = s.provider.kind === 'chatgpt' ? s.provider : s.savedProviders.chatgpt;
  const next: ProviderConfig = { kind: 'chatgpt', model: model ?? prev?.model ?? DEFAULT_CHATGPT_MODEL, accountRevision: crypto.randomUUID(), account: email || GENERIC_ACCOUNT };
  return { provider: next, savedProviders: { ...s.savedProviders, [s.provider.kind]: s.provider, chatgpt: next } };
}

/** After sign-out: ChatGPT stays chosen but not connected, so nothing is sent and the pages ask for a sign-in. */
export function signedOutPatch(s: Settings): Partial<Settings> {
  const clear = (p: ProviderConfig | undefined) => (p?.kind === 'chatgpt' ? { ...p, account: undefined, accountRevision: undefined } : p);
  const saved = s.savedProviders.chatgpt;
  return {
    ...(s.provider.kind === 'chatgpt' && { provider: clear(s.provider)! }),
    ...(saved && { savedProviders: { ...s.savedProviders, chatgpt: clear(saved)! } }),
  };
}
