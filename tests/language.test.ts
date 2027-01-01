import { beforeAll, expect, it, vi } from 'vitest';
import { foreignParagraphs } from '../src/content/language';
import { __setWasmUrl, lintLocal } from '../src/core/local';

beforeAll(() => {
  const rel = '../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm';
  __setWasmUrl(new URL(rel, import.meta.url).href);
});

/** What Chrome's detector said about each paragraph (Chromium, December 2026): language, and whether it was sure. */
const CHROME: Record<string, [string, boolean]> = {
  'Hola María, te escribo para confirmar la reunión del jueves por la tarde.': ['es', true],
  'Bonjour, je vous écris pour confirmer notre rendez-vous.': ['fr', true],
  'Hola, ¿cómo estás?': ['es', false],
  'Vamos marcar uma reunião para amanhã': ['pt', false],
  'Gracias por todo': ['pt', false],
  'No puedo ir hoy, lo siento mucho.': ['es', false],
  'pls send teh invoice asap': ['fr', false],
  'Teh quik brwon fox jumsp ovr teh lazzy dog': ['lb', false],
  'Kubernetes nginx kubectl yaml configmap': ['xh', false],
  'Wrok form hmoe tomorow': ['pt', false],
  'I recieve teh package and definately beleive it.': ['en', false],
};
const detect = async (t: string) => ({ isReliable: CHROME[t]![1], languages: [{ language: CHROME[t]![0] }] });
const check = async (text: string, expected = ['en-US']) => {
  const flags = await lintLocal(text, { dialect: 'american', dictionary: [] });
  const { spans, most } = await foreignParagraphs(text, flags, expected, detect);
  return { foreign: spans.map((s) => text.slice(s.start, s.end)), most };
};
const [ES, FR, HOLA, PT, GRACIAS, SORRY] = Object.keys(CHROME) as [string, string, string, string, string, string];

it.each([ES, FR, HOLA, PT, 'Спасибо за помощь', '今日は会議があります。'])('leaves "%s" to others', async (text) => {
  expect(await check(text)).toEqual({ foreign: [text], most: true });
});

it.each(Object.keys(CHROME).slice(6))('still checks misspelled or technical English: "%s"', async (text) => {
  expect(await check(text)).toEqual({ foreign: [], most: false });
});

it('believes an unsure guess at a language the reader or page uses', async () => {
  expect((await check(SORRY)).foreign).toEqual([]);
  expect((await check(SORRY, ['en-US', 'es-MX'])).foreign).toEqual([SORRY]);
});

it('judges each paragraph, and lets short ones follow the rest of the field', async () => {
  const typo = 'I recieve teh package and definately beleive it.';
  expect(await check(`${typo}\n${ES}`)).toEqual({ foreign: [ES], most: true });
  expect((await check(`${ES}\n\n${GRACIAS}\nMaría`)).foreign).toContain(GRACIAS);
  expect((await check(`${typo}\n${typo}\n${GRACIAS}`)).foreign).toEqual([]);
});

it('checks as usual when the detector fails', async () => {
  const flags = await lintLocal(ES, { dialect: 'american', dictionary: [] });
  expect(await foreignParagraphs(ES, flags, [], () => Promise.reject(new Error('gone')))).toEqual({ spans: [], most: false });
  // Chrome's own throws at once after an update.
  vi.stubGlobal('chrome', { i18n: { detectLanguage: () => { throw new Error('Extension context invalidated.'); } } });
  expect(await foreignParagraphs(ES, flags, [])).toEqual({ spans: [], most: false });
  vi.unstubAllGlobals();
});
