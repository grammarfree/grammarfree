import { PROVIDERS } from '../../src/core/providers';
import type { ProviderConfig, ProviderKind, Settings } from '../../src/core/types';

/** A short note with real mistakes for Harper to mark: three for correctness, one for clarity. */
export const PRACTICE =
  'Thanks for the invite! I definately want to come, but their is one problem. My train gets in at seven, and the the venue closes at eight. Could we meet some where near the station instead?';

/** The screens, in order; each id is also the hash that opens the page at that screen. */
export const STEPS = ['hello', 'ai', 'anywhere', 'done'] as const;
export type Step = (typeof STEPS)[number];

/** The mistakes planted in PRACTICE: what is wrong, and what the fix reads as. */
const MISTAKES = [
  { id: 'spelling', wrong: 'definately', label: 'Spelling' },
  { id: 'grammar', wrong: 'their is', label: 'Grammar' },
  { id: 'repeat', wrong: 'the the', label: 'Repeated word' },
  { id: 'split', wrong: 'some where', label: 'Split word' },
] as const;

export interface Fix { id: string; label: string; done: boolean }

/** Which planted mistakes the note no longer contains, so the guide can tick them off as they are fixed. */
export function practiceProgress(note: string): Fix[] {
  const text = note.toLowerCase();
  return MISTAKES.map((m) => ({ id: m.id, label: m.label, done: !text.includes(m.wrong) }));
}

/** The stored Gemini key, whether or not Gemini is the provider in use. */
export const geminiKey = (s: Settings) => (s.provider.kind === 'gemini' ? s.provider.apiKey : s.savedProviders.gemini?.apiKey) ?? '';

/**
 * Switch to a provider, starting from its last setup, and keep the one in use
 * now in savedProviders so choosing it again in settings brings it back.
 */
export function switchProvider(s: Settings, kind: ProviderKind, change: Partial<ProviderConfig> = {}): Partial<Settings> {
  const p = PROVIDERS[kind];
  const from = s.provider.kind === kind ? s.provider : (s.savedProviders[kind] ?? { kind, baseUrl: p.baseUrl, model: p.model });
  const next: ProviderConfig = { ...from, ...change, kind };
  return { provider: next, savedProviders: { ...s.savedProviders, [s.provider.kind]: s.provider, [kind]: next } };
}

/** Removes the Gemini key without switching away from the provider in use. */
export function clearGeminiKey(s: Settings): Partial<Settings> {
  const current = s.provider.kind === 'gemini' ? s.provider : s.savedProviders.gemini;
  if (!current) return {};
  const next: ProviderConfig = { ...current, apiKey: '' };
  return { ...(s.provider.kind === 'gemini' && { provider: next }), savedProviders: { ...s.savedProviders, gemini: next } };
}

/** A failed connection test in plain words, with what to do about it. */
export function plainError(kind: ProviderKind, message: string): { message: string; hint?: string } {
  const { label, needsKey } = PROVIDERS[kind];
  if (needsKey && /api[ _]key[ _]not[ _]valid|api_key_invalid|rejected the api key|\b(401|403)\b|unauthori[sz]ed|permission_denied/i.test(message)) {
    return kind === 'gemini'
      ? { message: "Google didn't accept this key.", hint: 'Copy the whole key from Google AI Studio and paste it again.' }
      : { message: `${label} didn't accept the key.`, hint: 'Check the key in settings.' };
  }
  if (/failed to fetch|networkerror|network error|couldn't reach/i.test(message)) {
    return { message: `grammarfree couldn't reach ${label}.`, hint: 'Check your internet connection, then test again.' };
  }
  // Providers answer errors as JSON; the message inside is the readable part.
  const detail = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(message)?.[1];
  if (detail) return { message: `${label} returned an error: ${detail.replace(/\\(.)/g, '$1')}` };
  return { message };
}

/** Chrome warns on every Prompt API call that doesn't name its languages. */
export const CHROME_AI_LANGUAGES = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export type ChromeAi = 'available' | 'downloadable' | 'downloading' | 'unavailable';

/**
 * Whether this browser has Chrome's built-in AI (the Prompt API). Anything that
 * can't be confirmed, including no answer in time, counts as unavailable.
 */
export async function detectChromeAi(scope: object = globalThis, wait = 2000): Promise<ChromeAi> {
  const lm = (scope as { LanguageModel?: { availability?: (o?: object) => Promise<unknown> } }).LanguageModel;
  if (typeof lm?.availability !== 'function') return 'unavailable';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      lm.availability(CHROME_AI_LANGUAGES),
      new Promise((resolve) => (timer = setTimeout(resolve, wait, 'unavailable'))),
    ]);
    return answer === 'available' || answer === 'downloadable' || answer === 'downloading' ? answer : 'unavailable';
  } catch {
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Has Chrome download Gemini Nano, reporting progress from 0 to 1, and resolves
 * once it is ready. Chrome only starts the download from a click, so call this
 * before anything else in the click handler.
 */
export async function downloadChromeAi(onProgress: (fraction: number) => void, scope: object = globalThis): Promise<void> {
  const lm = (scope as { LanguageModel: { create: (o: object) => Promise<{ destroy?: () => void }> } }).LanguageModel;
  const session = await lm.create({
    ...CHROME_AI_LANGUAGES,
    monitor(m: EventTarget) {
      m.addEventListener('downloadprogress', (e) => onProgress(Number((e as ProgressEvent).loaded) || 0));
    },
  });
  session.destroy?.();
}
