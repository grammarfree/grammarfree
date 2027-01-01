import { detectAiTells } from '../core/aitells';
import { isConfigured, send } from '../core/storage';
import type { Suggestion } from '../core/types';
import type { Mark } from '../core/dismissals';
import { CATEGORIES } from '../core/types';
import { fieldFor, readField, type Field } from './geometry';
import { HistoryField, rebaseEntries } from './history';
import { countWords } from './insights';
import { foreignParagraphs } from './language';
import { isRateLimited } from './mood';
import { store } from './store';
import { dismissKey, mergeSuggestions, rebase, sentenceAround, type TextModel } from './text';

export type AiStatus =
  | { state: 'off' }
  | { state: 'unconfigured' }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'done' }
  | { state: 'error'; message: string; code?: string };

/** What AI results depend on besides the text. */
const aiInputs = () => {
  const s = store.settings;
  return JSON.stringify([s.aiChecks, s.providerRevision, s.configured, s.provider.kind, s.provider.model, s.dialect, s.categories, s.strictness, s.writingHelpers, store.goals()]);
};

const LOCAL_DELAY = 300;
const AI_DELAY_MS: Record<NonNullable<typeof store.settings.checkDelay>, number> = {
  fast: 900,
  normal: 1500,
  relaxed: 3000,
};

/** What names `s` among the remembered dismissals. */
export const markOf = (s: Suggestion, text: string): Mark => ({ key: dismissKey(s), sentence: sentenceAround(text, s.start, s.end) });

/** Flags those of `list`, found in `text`, that were dismissed on this site before. */
async function recalled(list: Suggestion[], text: string): Promise<Suggestion[]> {
  if (!list.length) return list;
  const res = await send({ type: 'recall', marks: list.map((s) => markOf(s, text)) });
  return res?.ok ? list.map((s, i) => (res.data?.[i] === true ? { ...s, remembered: true } : s)) : list;
}

let nextId = 0;

/**
 * One text field being checked. Instant local checks run shortly after typing
 * stops; AI checks wait a little longer. Results that arrive after further edits
 * are carried across them rather than thrown away.
 */
export class FieldSession {
  readonly id = ++nextId;
  readonly historyField = new HistoryField<FieldSession>(this);
  text = '';
  model: TextModel | null = null;
  suggestions: Suggestion[] = [];
  linting = false;
  /** Most of the text is in another language, so on-device checks have nothing to say about it. */
  foreign = false;
  ai: AiStatus = { state: 'idle' };

  private local: Suggestion[] = [];
  private aiResults: Suggestion[] = [];
  private seq = { local: 0, ai: 0 };
  private applied = { local: 0, ai: 0 };
  private timers: { local?: ReturnType<typeof setTimeout>; ai?: ReturnType<typeof setTimeout> } = {};
  /** aiInputs() for the AI results held. */
  private aiFor = '';
  /** Snapshot of text immediately after a grammarfree accept/rewrite so accepting a fix does not trigger endless AI re-nitpicking. */
  private settledText: string | null = null;
  private disposed = false;
  /** Called when the merged suggestions have been rebuilt, so a caret resting in a newly marked word can open its card. */
  onMarks?: () => void;
  /** Set while one edit stands for several (Fix all): the text after each, so marks are carried across them in turn. */
  steps: string[] | null = null;

  constructor(readonly el: Field) {
    this.sync(true);
  }

  /**
   * Mark the current text (right after grammarfree applied an accepted suggestion
   * or rewrite) as settled so AI does not immediately re-check and propose a chain
   * of follow-up nitpicks. Typing new text automatically clears this.
   */
  markSettled() {
    this.settledText = this.text;
    clearTimeout(this.timers.ai);
    this.timers.ai = undefined;
  }

  /** Re-read the field. Returns true when the text changed. */
  sync(force = false): boolean {
    const { text, model } = readField(this.el);
    this.model = model;
    if (!force && text === this.text) return false;
    const old = this.text;
    if (old !== text && store.session === this) store.done = false;
    this.text = text;
    if (this.settledText !== null && text !== this.settledText) this.settledText = null;
    // One diff over the whole of such an edit would drop every mark between the first change and the last.
    let from = old;
    // The steps are used once, on the sync that first sees the edit.
    for (const to of old !== text && this.steps?.at(-1) === text ? this.steps : [text]) {
      rebaseEntries(store.history, this.historyField, from, to);
      this.local = rebase(this.local, from, to);
      this.aiResults = rebase(this.aiResults, from, to);
      from = to;
    }
    store.invalidateGeometry();
    this.remerge();
    this.schedule();
    return true;
  }

  /** A dictionary word was removed: check again, keeping current marks until the results arrive. */
  refresh() {
    this.settledText = null;
    this.remerge();
    this.schedule(true);
  }

  /** Settings or goals changed: drop AI results, ignore any check in flight, and check again. */
  recheck() {
    this.settledText = null;
    this.invalidate('ai');
    this.aiResults = [];
    this.remerge();
    this.schedule(true);
  }

  /** Stop checking while the field is not the active one; nothing is sent until resume(). */
  pause() {
    clearTimeout(this.timers.local);
    clearTimeout(this.timers.ai);
    this.timers = {};
    if (this.ai.state !== 'checking') return;
    this.invalidate('ai');
    this.ai = { state: 'idle' };
  }

  /**
   * Check again on return: settings, goals or the dictionary may have changed
   * while another field was active, or the last check may have failed.
   * Unchanged paragraphs come from the cache, so this costs no requests.
   */
  resume() {
    // Results made for other settings or goals go, even if the new check fails.
    if (this.aiFor !== aiInputs()) return this.recheck();
    this.remerge();
    this.schedule(true);
  }

  remerge() {
    const hidden = store.hiddenKinds;
    const all = mergeSuggestions(this.local, this.aiResults, store.dismissed, store.settings.dictionary, store.settings.rulesOff);
    const next = hidden.size ? all.filter((s) => !hidden.has(s.category)) : all;
    const changed = next.length !== this.suggestions.length || next.some((s, i) => {
      const previous = this.suggestions[i]!;
      return s.id !== previous.id || s.start !== previous.start || s.end !== previous.end;
    });
    this.suggestions = next;
    if (changed) store.invalidateGeometry();
    else store.update();
    this.onMarks?.();
  }

  get busy() {
    return this.linting || this.ai.state === 'checking';
  }

  /**
   * Nothing can check this field right now: on-device checks are off (or can't read
   * its language) and the AI is off, not connected or rate-limited, or every kind is hidden on this page.
   */
  get paused() {
    if (CATEGORIES.every((c) => store.hiddenKinds.has(c))) return true;
    const s = store.settings;
    if (s.localChecks && !this.foreign) return false;
    // From the settings, not this.ai, which stays 'idle' until the first AI pass.
    if (!s.aiChecks || !isConfigured(s)) return true;
    const ai = this.ai;
    return ai.state === 'error' && isRateLimited(ai.message, ai.code);
  }

  /** Show again what an undone dismissal had flagged as remembered. */
  restore(keys: string[]) {
    const unflag = (s: Suggestion) => (s.remembered && keys.includes(dismissKey(s)) ? { ...s, remembered: false } : s);
    this.local = this.local.map(unflag);
    this.aiResults = this.aiResults.map(unflag);
  }

  private schedule(now = false) {
    clearTimeout(this.timers.local);
    clearTimeout(this.timers.ai);
    this.timers.local = setTimeout(() => {
      this.timers.local = undefined;
      void this.runLocal();
    }, now ? 0 : LOCAL_DELAY);
    if (this.settledText === this.text) {
      this.timers.ai = undefined;
      return;
    }
    const aiDelay = AI_DELAY_MS[store.settings.checkDelay ?? 'normal'];
    this.timers.ai = setTimeout(() => {
      this.timers.ai = undefined;
      void this.runAi();
    }, now ? 0 : aiDelay);
  }

  /** Make any result still in flight arrive as stale, so it is ignored, and stop paying for an AI one. */
  private invalidate(kind: 'local' | 'ai') {
    if (kind === 'ai' && this.applied.ai < this.seq.ai) void send({ type: 'cancel-check', fieldId: this.id });
    this.applied[kind] = ++this.seq[kind];
  }

  private async runLocal() {
    if (!store.settings.localChecks || !this.text.trim() || fieldFor(this.el) !== this.el) {
      this.invalidate('local');
      this.linting = false;
      this.foreign = false;
      this.local = [];
      this.remerge();
      return;
    }
    const text = this.text;
    const seq = ++this.seq.local;
    this.linting = true;
    store.update();
    const ask = () => send({ type: 'lint', text, fieldId: this.id, revision: seq });
    let res = await ask();
    // The worker stopped mid-check, which would read as "All clear". Ask once more unless newer text has gone out.
    if (!res.ok && res.code === 'no-answer' && seq === this.seq.local) res = await ask();
    const foreign = res.ok ? await foreignParagraphs(text, res.data) : null;
    let found: Suggestion[] = [];
    let foreignText = false;
    if (res.ok && foreign) {
      const helpers = store.settings.writingHelpers ?? { factCheck: true, aiTells: true };
      const tells = helpers.aiTells ? detectAiTells(text, isConfigured(store.settings) && store.settings.aiChecks) : [];
      const english = [...res.data, ...tells].filter((x) => !foreign.spans.some((p) => x.start >= p.start && x.end <= p.end));
      foreignText = foreign.most && !english.length;
      found = await recalled(english, text);
    }
    if (this.disposed || seq < this.applied.local) return;
    this.applied.local = seq;
    if (seq === this.seq.local) this.linting = false;
    if (res.ok && foreign) {
      this.foreign = foreignText;
      this.local = rebase(found, text, this.text);
    }
    this.remerge();
  }

  private async runAi() {
    const identity = this.aiFor = aiInputs();
    const s = store.settings;
    if (!s.aiChecks || !isConfigured(s)) {
      this.invalidate('ai');
      this.ai = { state: s.aiChecks ? 'unconfigured' : 'off' };
      this.aiResults = [];
      this.remerge();
      return;
    }
    if (countWords(this.text) < 3 || fieldFor(this.el) !== this.el) {
      this.invalidate('ai');
      this.ai = { state: 'idle' };
      this.aiResults = [];
      this.remerge();
      return;
    }
    const text = this.text;
    const seq = ++this.seq.ai;
    this.ai = { state: 'checking' };
    store.update();
    const res = await send({ type: 'check', text, goals: store.goals(), fieldId: this.id });
    const found = res.ok ? await recalled(res.data, text) : [];
    if (this.disposed || seq < this.applied.ai || identity !== aiInputs()) return;
    this.applied.ai = seq;
    if (res.ok) {
      this.aiResults = rebase(found, text, this.text);
      if (seq === this.seq.ai) this.ai = { state: 'done' };
    } else if (seq === this.seq.ai) {
      this.ai = { state: 'error', message: res.error, code: res.code };
    }
    this.remerge();
  }

  /** Drop one suggestion before applying it, so a fix that only appends text cannot leave it behind. */
  forget(s: Pick<Suggestion, 'start' | 'end' | 'original'>) {
    const keep = (x: Suggestion) => !(x.start === s.start && x.end === s.end && x.original === s.original);
    this.local = this.local.filter(keep);
    this.aiResults = this.aiResults.filter(keep);
  }

  dispose() {
    this.disposed = true;
    this.pause();
  }
}
