import { Engine } from '../src/core/engine';
import { describeRules, lintLocal } from '../src/core/local';
import { forget, recall, remember, type Mark } from '../src/core/dismissals';
import { ProviderError, listModels, mayContact, notAllowed } from '../src/core/providers';
import { CLOSABLE_ALARM, clearClosableRule } from '../src/core/providers/transport';
import { signIn as chatGptSignIn } from '../src/core/chatgpt/flow';
import { listChatGptModels, pickModel } from '../src/core/chatgpt/inference';
import { currentStatus, revoke, signOut as chatGptSignOut } from '../src/core/chatgpt/session';
import { signedOutPatch, useChatGpt } from '../src/core/chatgpt/settings';
import { endSessions, readState, STORAGE_KEY } from '../src/core/chatgpt/store';
import { activeOn, addReport, bumpStats, contentSettings, leftChange, loadSettings, locked, nextWake, recordStatsEvent, sameProvider, saveLeftChanges, SETUP_CHANGED, updateSettings, withWord } from '../src/core/storage';
import { findStyle, styleForHost } from '../src/core/styles';
import type { BuddyColor, Request, Response, ResponseMap, Settings } from '../src/core/types';
import { BADGE_COLOR, BADGE_TEXT_COLOR, buttonState } from '../src/core/badge';
import { checkForUpdate, dismissUpdate, getUpdateStatus, isStoreInstall, UPDATE_ALARM } from '../src/core/updates';
import { isStored } from '../src/pages/connection';
import { buddyShapes, drawIcon, type IconMood } from '../src/ui/buddy/icon';
import { listenForDevReload } from '../src/dev/reload';

const engine = new Engine();
engine.onCheckSent = () => void bumpStats('checks');

/**
 * Incognito tabs leave no statistics: no counts and no dismissed words. What the user presses
 * a button to save there, such as a report or a dictionary word, is still saved.
 */
const counted = (sender: chrome.runtime.MessageSender) => !sender.tab?.incognito;

const SAMPLE = 'Their going to the libary tomorow, and me and him was planning to joins them.';

/** Checks run on their own as the user types, so refuse them where the user has switched us off or paused. */
const switchedOff = (s: Settings, sender: chrome.runtime.MessageSender) => !activeOn(s, sender.url ? hostOf(sender.url) : '');

/** The style a request asks for: one it names, none when it says null, else the sender's site default. */
const styleFor = (s: Settings, styleId: string | null | undefined, sender: chrome.runtime.MessageSender) =>
  styleId === undefined ? styleForHost(s, sender.url ? hostOf(sender.url) : '') : findStyle(s, styleId);

/*
  The toolbar button is the buddy in the user's paper colour. It sleeps, its colour
  faded, wherever grammarfree is off: everywhere while paused, or on one tab whose
  site the user switched off. Pages report in (see 'paint-button') because the
  worker can't read a tab's address without the tabs permission.
*/
const images = new Map<string, Record<number, ImageData>>();

function iconImages(color: BuddyColor, mood: IconMood) {
  const key = `${color}:${mood}`;
  let set = images.get(key);
  if (!set) {
    set = {};
    for (const size of [16, 32]) {
      const ctx = new OffscreenCanvas(size, size).getContext('2d')!;
      drawIcon(ctx, buddyShapes(color, mood, { small: size < 24 }), size);
      set[size] = ctx.getImageData(0, 0, size, size);
    }
    images.set(key, set);
  }
  return set;
}

/** The badge on the button: text and a neutral grey while off or paused, none otherwise. */
async function setBadge(text: string, tabId?: number) {
  const target = tabId === undefined ? {} : { tabId };
  await chrome.action.setBadgeText({ ...target, text });
  if (text) {
    await chrome.action.setBadgeBackgroundColor({ ...target, color: BADGE_COLOR });
    await chrome.action.setBadgeTextColor?.({ ...target, color: BADGE_TEXT_COLOR });
  }
}

/** The button on every tab that hasn't reported its own state. */
async function paintButton(s: Settings) {
  const state = buttonState(s, '');
  await chrome.action.setIcon({ imageData: iconImages(s.buddy.color, state.on ? 'clear' : 'asleep') });
  await chrome.action.setTitle({ title: state.title });
  await setBadge(state.badge);
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** One tab's button. Chrome drops it when the tab loads a new page, which then reports again. */
async function paintTab(tabId: number, host: string, s: Settings) {
  if (host.includes('://')) {
    host = hostOf(host);
    await chrome.storage.session.set({ [PAINTED + tabId]: host });
  }
  const state = buttonState(s, host);
  await chrome.action.setIcon({ tabId, imageData: iconImages(s.buddy.color, state.on ? 'clear' : 'asleep') });
  await chrome.action.setTitle({ tabId, title: state.title });
  await setBadge(state.badge, tabId);
}

/*
  Tabs painted, by id, with their address: those a page reported and those the
  popup painted. The worker repaints them itself when a pause ends or the settings
  change, without waiting on the page, which may be asleep in the background. A page
  open since before grammarfree was installed or updated has no content script to
  report anything, so only the popup covers it. Kept in session storage
  because the worker sleeps; Chrome clears both on restart.
*/
const PAINTED = 'painted:';

let turn: Promise<unknown> = Promise.resolve();

/**
 * Button work takes turns, and each turn reads the settings as they are then, so
 * an older paint never lands over a newer one and a forgotten tab stays forgotten.
 */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = turn.then(work);
  turn = run.catch(() => {});
  return run;
}

const WAKE = 'wake';

async function repaint() {
  const s = await loadSettings();
  // Repaint again when a pause ends; a page wakes itself (checker.tsx) and reports in.
  const wake = Math.min(...[nextWake(s, ''), ...Object.values(s.sitePauses)].filter((t): t is number => typeof t === 'number'));
  if (Number.isFinite(wake)) await chrome.alarms.create(WAKE, { when: wake + 500 });
  else await chrome.alarms.clear(WAKE);
  await paintButton(s);
  const all = await chrome.storage.session.get(null);
  await Promise.all(
    Object.entries(all)
      .filter(([key]) => key.startsWith(PAINTED))
      .map(([key, url]) => paintTab(Number(key.slice(PAINTED.length)), String(url), s).catch(() => chrome.storage.session.remove(key))),
  );
}

/** The dismissals in a message, as far as they are well formed. */
const marksOf = (marks: unknown): Mark[] =>
  (Array.isArray(marks) ? marks : []).slice(0, 1000).filter((m): m is Mark => typeof m?.key === 'string' && typeof m.sentence === 'string');

/** Sign-in and sign-out only come from the extension's own pages, never from a content script running in a web page. */
const fromExtensionPage = (sender: chrome.runtime.MessageSender) => !!sender.url && sender.url.startsWith(chrome.runtime.getURL('/'));

let modelListing: AbortController | undefined;
let signingIn: Promise<ResponseMap['chatgpt-sign-in']> | undefined;

/** One sign-in at a time; a second click joins the first. Settings switch to ChatGPT only once the plan is usable. */
function startChatGptSignIn() {
  signingIn ??= (async () => {
    const controller = modelListing = new AbortController();
    // Keeps the worker alive while the user is in the ChatGPT tab.
    const status = await chatGptSignIn({ tick: () => void chrome.runtime.getPlatformInfo() });
    if (!status.planEnabled) return status;
    let models: string[] = [];
    try {
      models = await listChatGptModels({ signal: controller.signal });
    } catch {
      /* the default model still works for most accounts; the connection test says if not */
    }
    // Signed out while the model list loaded: leave the settings alone.
    controller.signal.throwIfAborted();
    const current = await currentStatus();
    if (!current.planEnabled) return current;
    // Only while the sign-in is still stored: an erase this worker never heard of may be ahead in the queue.
    await updateSettings(cur => {
      controller.signal.throwIfAborted();
      const previous = cur.provider.kind === 'chatgpt' ? cur.provider : cur.savedProviders.chatgpt;
      return useChatGpt(cur, status.email, pickModel(models, previous?.model));
    }, STORAGE_KEY);
    return currentStatus();
  })().finally(() => { signingIn = undefined; modelListing = undefined; });
  return signingIn;
}

const access = {
  'stay-awake': 'page',
  'get-content-settings': 'page', lint: 'page', check: 'page', 'cancel-check': 'page', rewrite: 'page', synonyms: 'page', tone: 'page',
  compose: 'page', test: 'extension', 'chatgpt-status': 'extension', 'chatgpt-sign-in': 'extension',
  'chatgpt-sign-out': 'extension', 'chatgpt-cancel-sign-in': 'extension', models: 'extension', accepted: 'page', dismissed: 'page', 'open-settings': 'page',
  'add-word': 'page', 'turn-on-ai': 'page', 'site-style': 'page', 'quick-set': 'page', 'pause-site': 'page',
  report: 'page', 'update-status': 'extension', 'check-update': 'extension', 'dismiss-update': 'extension',
  'paint-button': 'page', 'rule-off': 'page', 'rule-on': 'page', remember: 'page', forget: 'page', recall: 'page', 'describe-rules': 'extension',
} satisfies Record<Request['type'], 'page' | 'extension'>;

async function handle(req: Request, sender: chrome.runtime.MessageSender): Promise<ResponseMap[Request['type']]> {
  if (!Object.prototype.hasOwnProperty.call(access, req.type)) throw new Error('Unknown operation.');
  if (sender.id !== chrome.runtime.id) throw new Error('Unknown sender.');
  if (!fromExtensionPage(sender)) {
    if (!sender.tab || access[req.type] === 'extension') throw new Error('Not available here.');
    if ((req.type === 'site-style' || req.type === 'pause-site') && req.host !== hostOf(sender.url ?? '')) throw new Error('Invalid site.');
  }
  switch (req.type) {
    case 'get-content-settings':
    case 'lint': case 'check': case 'cancel-check': case 'rewrite': case 'synonyms': case 'tone': case 'compose': case 'test':
      return handleWriting(req, sender);
    case 'chatgpt-status':
      return currentStatus();
    case 'chatgpt-sign-in':
      return startChatGptSignIn();
    case 'chatgpt-sign-out': {
      modelListing?.abort();
      const open = signingIn;
      const { revoked } = await chatGptSignOut({}, async () => {
        // A sign-in that was open stops with the sign-out; let it finish before the settings are cleared.
        await open?.catch(() => {});
        await updateSettings(signedOutPatch);
      });
      return { revoked };
    }
    // Sent by eraseAll before it clears storage: stops what signing out would, without writing anything. The
    // sign-in is revoked once it is gone from storage (see storage.onChanged below).
    case 'chatgpt-cancel-sign-in':
      modelListing?.abort();
      endSessions();
      return null;
    case 'models':
      if (!(await mayContact(req.provider))) throw notAllowed(req.provider);
      // Erased or replaced since the page sent it: its key goes nowhere. The lock lets a save under way land first.
      if (!(await locked(() => isStored(req.provider)))) throw new Error(SETUP_CHANGED);
      return listModels(req.provider);
    case 'accepted':
      if (counted(sender)) await recordStatsEvent({ kind: 'accepted', category: req.category });
      return null;
    case 'dismissed':
      if (counted(sender)) await recordStatsEvent({ kind: 'dismissed', category: req.category, word: req.word });
      return null;
    case 'open-settings':
      if (req.section) {
        await chrome.tabs.create({ url: chrome.runtime.getURL(`/options.html#${encodeURIComponent(req.section)}`) });
      } else {
        await chrome.runtime.openOptionsPage();
      }
      return null;
    case 'add-word': {
      const word = req.word.trim();
      if (word) await updateSettings((cur) => ({ dictionary: withWord(cur.dictionary, word) }));
      return null;
    }
    case 'rule-off':
    case 'rule-on': {
      const { rule, type } = req;
      if (typeof rule !== 'string' || !/^\w{1,100}$/.test(rule)) return null;
      await updateSettings((cur) => {
        const rest = cur.rulesOff.filter((r) => r !== rule);
        return { rulesOff: type === 'rule-off' ? [...rest, rule] : rest };
      });
      return null;
    }
    // The site is the sender's, whatever the message says. Incognito records nothing.
    case 'remember':
    case 'forget':
      if (!sender.tab?.incognito) await (req.type === 'remember' ? remember : forget)(hostOf(sender.url ?? ''), marksOf(req.marks));
      return null;
    case 'recall':
      return recall(hostOf(sender.url ?? ''), marksOf(req.marks));
    case 'describe-rules':
      return describeRules(req.rules, (await loadSettings()).dialect);
    case 'turn-on-ai':
      await updateSettings({ aiChecks: true });
      return null;
    case 'site-style': {
      const { host, styleId } = req;
      if (!host) return null;
      await updateSettings((cur) => {
        const { [host]: _old, ...rest } = cur.siteStyles;
        return { siteStyles: styleId ? { ...rest, [host]: styleId } : rest };
      });
      return null;
    }
    case 'quick-set': {
      // Only these fields, whatever else a message carries.
      const { goals, dialect, categories, showBuddy, activeStyle } = req.patch;
      const patch = Object.fromEntries(Object.entries({ goals, dialect, showBuddy, activeStyle }).filter(([, v]) => v !== undefined));
      // Categories come one at a time and join what is stored, so two tabs don't undo each other.
      await updateSettings((cur) => ({ ...patch, ...(categories ? { categories: { ...cur.categories, ...categories } } : {}) }));
      return null;
    }
    case 'pause-site': {
      const { host, until } = req;
      if (!host) return null;
      await updateSettings((cur) =>
        until === 'forever'
          ? { disabledSites: cur.disabledSites.includes(host) ? cur.disabledSites : [...cur.disabledSites, host] }
          : { sitePauses: { ...cur.sitePauses, [host]: until } },
      );
      return null;
    }
    case 'report':
      await addReport({ ...req.report, at: Date.now() });
      return null;
    case 'update-status':
      return getUpdateStatus();
    case 'check-update':
      return checkForUpdate({ force: true });
    case 'dismiss-update':
      await dismissUpdate(req.version);
      return null;
    case 'paint-button': {
      if (sender.tab) {
        // A page speaks for its own tab: the top frame only, not the frames inside it.
        const { id } = sender.tab;
        const url = sender.url;
        if (id === undefined || sender.frameId !== 0 || !url) return null;
        // Remembered like the popup's tabs, so a pause ending or a settings change repaints this tab too.
        await inTurn(async () => {
          await chrome.storage.session.set({ [PAINTED + id]: hostOf(url) });
          await paintTab(id, hostOf(url), await loadSettings());
        });
        return null;
      }
      // The popup speaks for the tab it opened on, while that tab still shows the same
      // site. The click that opened the popup lets the worker read the tab's address
      // until it navigates away.
      const { tabId, url } = req;
      if (tabId === undefined || !url) return null;
      await inTurn(async () => {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab?.url || hostOf(tab.url) !== hostOf(url)) return;
        await chrome.storage.session.set({ [PAINTED + tabId]: hostOf(tab.url) });
        await paintTab(tabId, hostOf(tab.url), await loadSettings());
      });
      return null;
    }
    case 'stay-awake':
      return null;
    default: throw new Error('Unknown operation.');
  }
}

/** One field in one page, across tabs and frames. */
const fieldKey = (sender: chrome.runtime.MessageSender, fieldId: number | undefined) =>
  fieldId === undefined ? undefined : JSON.stringify([sender.tab?.id, sender.documentId ?? sender.frameId, fieldId]);

const lastLocalCheckBump = new Map<string, number>();

async function handleWriting(req: Extract<Request, { type: 'get-content-settings' | 'lint' | 'check' | 'cancel-check' | 'rewrite' | 'synonyms' | 'tone' | 'compose' | 'test' }>, sender: chrome.runtime.MessageSender) {
  const s = await loadSettings();
  if (req.type === 'get-content-settings') {
    const cardShortcut = (await chrome.commands.getAll()).find((c) => c.name === 'check-page')?.shortcut ?? '';
    return { ...(await contentSettings(s, hostOf(sender.url ?? ''))), cardShortcut };
  }
  if ((req.type === 'lint' || req.type === 'check') && switchedOff(s, sender)) return [];
  switch (req.type) {
    case 'lint': {
      if (!s.localChecks) return [];
      const dict = new Set(s.dictionary.map((w) => w.toLowerCase()));
      const field = fieldKey(sender, req.fieldId);
      const out = await lintLocal(req.text, { dialect: s.dialect, dictionary: s.dictionary }, field, req.revision);
      const filtered = out.filter((x) => !(x.category === 'correctness' && dict.has(x.original.trim().toLowerCase())));
      if (counted(sender) && req.text.trim().length >= 12) {
        const key = field ?? String(sender.tab?.id ?? 'page');
        const now = Date.now();
        if (now - (lastLocalCheckBump.get(key) ?? 0) > 20_000) {
          lastLocalCheckBump.set(key, now);
          void recordStatsEvent({ kind: 'check' });
        }
      }
      return filtered;
    }
    case 'check': {
      if (!s.aiChecks) return [];
      return engine.check(req.text, s, req.goals, { field: fieldKey(sender, req.fieldId), count: counted(sender) });
    }
    // Read the settings first like a check does, so a cancel never overtakes the check it follows.
    case 'cancel-check':
      engine.cancel(fieldKey(sender, req.fieldId)!);
      return null;
    case 'rewrite':
      return engine.rewrite(req.text, req.mode, s, {
        instruction: req.instruction,
        context: req.context,
        goals: req.goals,
        style: styleFor(s, req.styleId, sender),
      });
    case 'synonyms':
      return engine.synonyms(req.word, req.sentence, s);
    case 'tone':
      return engine.tone(req.text, s);
    case 'compose':
      return engine.compose(req.prompt, s, req.goals, styleFor(s, req.styleId, sender));
    case 'test':
      // Another window may have saved another provider, or erased this one. The message's own fields are never used.
      if (!req.provider || !sameProvider(s.provider, req.provider)) throw new Error(SETUP_CHANGED);
      return engine.check(SAMPLE, s, s.goals, { fresh: true });
  }
}

export default defineBackground(() => {
  // First, before any request can add the rule.
  void clearClosableRule();
  void chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
  if (__GF_DEV_RELOAD__) listenForDevReload();

  const scheduleUpdateCheck = () => {
    if (isStoreInstall()) return;
    void chrome.alarms.create(UPDATE_ALARM, { delayInMinutes: 1, periodInMinutes: 60 * 24 });
  };

  const CHECK_MENU_ID = 'gf-check-field';
  const ensureContextMenu = () => {
    if (!chrome.contextMenus?.create) return;
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      chrome.contextMenus.create(
        { id: CHECK_MENU_ID, title: 'Check with grammarfree', contexts: ['editable'] },
        () => void chrome.runtime.lastError,
      );
    });
  };
  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== CHECK_MENU_ID || tab?.id === undefined) return;
    const opts = typeof info.frameId === 'number' ? { frameId: info.frameId } : undefined;
    chrome.tabs.sendMessage(tab.id, { type: 'gf:check-on-demand' }, opts ?? {}).catch(() => {});
  });

  // A fresh install opens the setup page; updates and Chrome restarts stay quiet.
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('/welcome.html') });
    void inTurn(repaint);
    scheduleUpdateCheck();
    ensureContextMenu();
  });

  // Chrome forgets a painted button when it restarts, and the buddy changes with the settings.
  chrome.runtime.onStartup.addListener(() => {
    void inTurn(repaint);
    scheduleUpdateCheck();
    ensureContextMenu();
  });
  // Save the changes of pages that closed before they could: one just made, or one from before Chrome quit.
  void saveLeftChanges();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && leftChange(changes)) void saveLeftChanges();
    // Only an erase removes the ChatGPT record. The page that erased may be gone and never handles tokens, so the
    // worker revokes what was there, as signing out does. Nothing waits for it and nothing is stored again.
    const signIn = area === 'local' ? changes[STORAGE_KEY] : undefined;
    if (signIn && !signIn.newValue) void revoke(readState(signIn.oldValue));
    if (area === 'local' && changes.settings) {
      void inTurn(repaint);
      void chrome.tabs.query({}).then(tabs => Promise.all(tabs.map(tab => tab.id === undefined ? undefined :
        chrome.tabs.sendMessage(tab.id, { type: 'gf:settings-changed' }).catch(() => {}))));
    }
  });
  // A new page drops the tab's painted button; its own page reports again if grammarfree runs there.
  const forget = (tabId: number) => void inTurn(() => chrome.storage.session.remove(PAINTED + tabId));
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === 'loading') forget(tabId);
  });
  chrome.tabs.onRemoved.addListener(forget);
  // Switching tabs: Chrome shows each tab's own button, but a pause may have ended while it sat in the background.
  chrome.tabs.onActivated.addListener(({ tabId }) =>
    void inTurn(async () => {
      const url = (await chrome.storage.session.get(PAINTED + tabId))[PAINTED + tabId];
      if (typeof url === 'string') await paintTab(tabId, url, await loadSettings()).catch(() => chrome.storage.session.remove(PAINTED + tabId));
    }),
  );
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === WAKE) void inTurn(repaint);
    else if (a.name === UPDATE_ALARM) void checkForUpdate();
    else if (a.name === CLOSABLE_ALARM) void clearClosableRule();
  });

  chrome.runtime.onMessage.addListener((req: Request, sender, respond: (r: Response<Request>) => void) => {
    if (!req || typeof req !== 'object' || typeof req.type !== 'string') {
      respond({ ok: false, error: 'Invalid operation.' });
      return false;
    }
    handle(req, sender).then(
      (data) => respond({ ok: true, data } as Response<Request>),
      (e: unknown) => respond({ ok: false, error: e instanceof Error ? e.message : String(e), ...(e instanceof ProviderError ? { code: e.code, status: e.status, retryAfterSec: e.retryAfterSec } : {}) }),
    );
    return true; // async response
  });

  // Keyboard shortcuts (chrome://extensions/shortcuts), passed to the page's content script.
  const COMMANDS: Record<string, string> = { 'open-assistant': 'gf:open-assistant', 'check-page': 'gf:check-page' };
  chrome.commands.onCommand.addListener(async (command) => {
    const type = COMMANDS[command];
    if (!type) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type }).catch(() => {});
  });
});
