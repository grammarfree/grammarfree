import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as actions from '../src/content/actions';
import type { FieldSession } from '../src/content/session';
import { store } from '../src/content/store';
import type { Suggestion } from '../src/core/types';

/* What a page says when a save made on it can't reach grammarfree, because that was updated since the page was opened. */

vi.mock('../src/content/geometry', async (real) => ({ ...(await real<object>()), editField: () => true }));

const NOT_SAVED = 'Not saved: grammarfree was updated. Reload this page and try again';
const WORD = { left: 40, top: 20, right: 80, bottom: 36 };
const typo = { id: 'typo', category: 'correctness', source: 'local', rule: 'SpellCheck', title: 'Spelling', original: 'qwzzk', replacements: ['quack'], explanation: '', start: 2, end: 7 } as Suggestion;

const sendMessage = vi.fn();
const reachable = { runtime: { id: 'gf', sendMessage } };
/** As measured in Chromium: the id is gone, and sendMessage throws instead of returning a promise that rejects. */
const update = () => vi.stubGlobal('chrome', { runtime: { sendMessage: () => { throw new Error('Extension context invalidated.'); } } });
const settled = () => new Promise((done) => setTimeout(done));
const before = { ...store };

beforeEach(() => {
  sendMessage.mockReset().mockResolvedValue({ ok: true, data: null });
  vi.stubGlobal('chrome', reachable);
  vi.stubGlobal('location', { hostname: 'mail.example' });
  vi.stubGlobal('requestAnimationFrame', () => {});
  const session = { text: 'A qwzzk day.', suggestions: [typo], historyField: {}, remerge() {}, restore() {}, recheck() {}, markSettled() {} };
  Object.assign(store, { session: session as unknown as FieldSession, settings: before.settings, history: [], card: { id: typo.id }, rects: new Map([[typo.id, [WORD]]]) });
});
afterEach(() => {
  actions.closePill();
  Object.assign(store, before);
  vi.unstubAllGlobals();
});

const ON_A_CARD: [string, () => unknown][] = [
  ['a word for the dictionary', () => actions.addToDictionary(typo.id)],
  ['a dismissal', () => actions.dismiss(typo.id)],
  ['dismissing all like it', () => actions.dismissAllLike(typo.id)],
  ['a rule turned off', () => actions.turnOffRule(typo.id)],
  ['a report', () => actions.reportFalsePositive(typo.id)],
];
const IN_THE_ASSISTANT: [string, () => unknown][] = [
  ...ON_A_CARD.slice(0, 2),
  ["the site's style", () => actions.setPageStyle('builtin:plain', true)],
  ['quick settings', () => actions.quickSet({ dialect: 'british' })],
  ['turning on AI', () => actions.turnOnAi()],
];

it.each(ON_A_CARD)('says by the word that %s was not saved, once grammarfree was updated', async (_what, save) => {
  update();
  save();
  await settled();
  expect(store.pill).toEqual({ anchor: WORD, tone: 'info', lead: NOT_SAVED });
});

it.each(IN_THE_ASSISTANT)('says it at the foot of the assistant for %s', async (_what, save) => {
  store.card = null;
  update();
  save();
  await settled();
  expect(store.pill).toEqual({ anchor: null, tone: 'info', lead: NOT_SAVED });
});

it('says it where Undo was pressed', async () => {
  actions.dismiss(typo.id);
  await settled();
  expect(store.pill).toMatchObject({ anchor: WORD, lead: 'Dismissed' });
  update();
  actions.undoFromPill();
  await settled();
  expect(store.pill).toEqual({ anchor: WORD, tone: 'info', lead: NOT_SAVED });
});

it('says nothing about a count that was lost', async () => {
  update();
  store.card = null;
  expect(actions.change(store.session!, 'fix', 2, 7, 'quack', { before: 'qwzzk', after: 'quack' })).toBeTruthy();
  await settled();
  expect(store.pill).toBeNull();
});

it.each([
  ['saves', { ok: true, data: null }],
  ['answers with a failure of its own', { ok: false, error: 'Storage is full.' }],
  ['stops before it can answer', undefined],
])('says nothing new when the worker %s', async (_what, answer) => {
  sendMessage.mockResolvedValue(answer);
  await actions.addToDictionary(typo.id);
  expect(store.pill).toBeNull();
  store.card = { id: typo.id };
  actions.reportFalsePositive(typo.id);
  await settled();
  expect(store.pill).toMatchObject({ lead: 'Reported and dismissed. Saved in this browser only' });
});
