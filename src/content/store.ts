import { DEFAULT_SETTINGS } from '../core/storage';
import { findStyle, styleForHost } from '../core/styles';
import type { Category, Goals, ReviewFilter, RewriteMode, Settings, Tone, WritingStyle } from '../core/types';
import type { HistoryEntry } from './history';
import type { Box, BuddyKind } from './layout';
import { aiFailed, DONE_FOR } from './mood';
import type { FieldSession } from './session';

export type Tab = 'review' | 'rewrite' | 'goals' | 'insights' | 'history';

/**
 * The note left where a card was after dismissing it ("Dismissed" with Undo) or when an
 * action failed, for a few seconds or until the next interaction. Accepting leaves none.
 */
export type Pill = {
  /** The word's rect when the pill was made; the pill stays there. Null for one about the assistant, which sits at its foot. */
  anchor: Box | null;
  tone: 'dismissed' | 'info';
  /** Text before the bold word, the bold word, and any text after it. */
  lead: string;
  word?: string;
  /** The history entry Undo acts on. */
  entry?: number;
};

/**
 * The rewrite toolbar for a selection, through each step of its short life.
 * `source` is the field's text when the selection was made, so the range can be
 * carried across later edits.
 */
export type Toolbar = { start: number; end: number; original: string; source: string } & (
  | { phase: 'menu'; more: boolean }
  | { phase: 'loading'; label: string }
  | { phase: 'result'; result: string; mode: RewriteMode; instruction?: string }
  | { phase: 'synonyms'; words: string[] }
  | { phase: 'error'; message: string; retry: () => void }
);

export type ToneState = { text: string; loading: boolean; tones?: Tone[]; error?: string };

/**
 * All in-page UI state. Plain fields, mutated directly, then `update()` schedules
 * one render on the next frame. Geometry is measured only when invalidated.
 */
class Store {
  settings: Settings & { configured?: boolean; providerRevision?: string; cardShortcut?: string } = DEFAULT_SETTINGS;
  /** Goals set in the assistant for this page; null means the user's defaults. */
  pageGoals: Goals | null = null;
  dismissed = new Set<string>();
  /** Kinds hidden on this page from the card's menu. */
  hiddenKinds = new Set<Category>();
  /** Changes made and suggestions declined on this page, newest first. In memory only. */
  history: HistoryEntry<FieldSession['historyField']>[] = [];

  session: FieldSession | null = null;
  /** Whether the session's field (or our UI for it) has focus, which shows the badge. */
  focused = false;
  /**
   * Viewport rects for the session's suggestions that show in the field, refreshed
   * every layout pass. Not cut to `box`; the marks layer clips to it.
   */
  rects = new Map<string, DOMRect[]>();
  /** Where the underline starts under each of a suggestion's rects, from its foot, so it sits under the baseline. */
  drops = new Map<string, number[]>();
  /** Where the field's text is visible, or null when the field is hidden. */
  box: Box | null = null;
  /** Where the buddy sits, or null when the field is too small or there is nowhere clear to put it. */
  buddy: { left: number; top: number; size: number; short: boolean; kind: BuddyKind } | null = null;
  /** The caret while the field has focus and nothing is selected, for the buddy to glance at. */
  caret: { x: number; y: number } | null = null;
  surface: 'light' | 'dark' = 'light';
  /** A rewrite just landed: the buddy folds into a crane for a moment. */
  private doneUntil = 0;
  get done() {
    if (this.session?.paused || this.failedSinceDone()) this.doneUntil = 0;
    return this.doneUntil > Date.now();
  }
  set done(value: boolean) {
    if (!value) this.doneOver = null;
    this.doneUntil = value ? Date.now() + DONE_FOR : 0;
  }
  /** Seconds elapsed in the active celebration, so a remounted buddy resumes mid-flight. */
  doneElapsed(): number {
    if (!this.done) return 0;
    return Math.max(0, (DONE_FOR - (this.doneUntil - Date.now())) / 1000);
  }
  /** The failure already showing when the celebration began. Only a newer one interrupts it. */
  private doneOver: readonly unknown[] | null = null;
  /** The assistant's Rewrite tab is showing an error: the buddy looks troubled until it clears. */
  rewriteFailed = false;

  /**
   * The suggestion card. `clicked`: the user opened it with a click, so Tab may move into it.
   * `focus`: it was asked for from the keyboard and takes focus once, when it is drawn.
   */
  card: { id: string; clicked?: boolean; focus?: boolean } | null = null;
  pill: Pill | null = null;
  /** The flagged word under the pointer. */
  hover: string | null = null;
  /** Suggestion highlighted in the field, from an open card or a row in the panel. */
  highlight: string | null = null;
  panel: { open: boolean; tab: Tab; expanded: string | null; filter: ReviewFilter } = {
    open: false, tab: 'review', expanded: null, filter: 'all',
  };
  toolbar: Toolbar | null = null;
  tone: ToneState | null = null;
  /** Set when the panel opens from the keyboard shortcut, so it takes focus once. */
  panelFocus = false;

  /** The style picked in the assistant for this page: undefined follows the site's default, null means none. */
  pageStyle: string | null | undefined = undefined;

  goals(): Goals {
    return this.pageGoals ?? this.settings.goals;
  }

  /** The writing style rewrites on this page follow, if any. */
  style(): WritingStyle | undefined {
    return this.pageStyle === undefined ? styleForHost(this.settings, location.hostname) : findStyle(this.settings, this.pageStyle);
  }

  /** Whether the buddy should show its error mood: a failed AI check, rewrite or toolbar request. */
  aiFailed(): boolean {
    return aiFailed({ check: this.session?.ai.state, rewrite: this.rewriteFailed, toolbar: this.toolbar?.phase });
  }

  /** What a failure is made of: each part is replaced, not mutated, when a new one arrives. */
  private failure(): readonly unknown[] {
    return [this.session?.ai, this.rewriteFailed, this.toolbar];
  }

  /** Start the celebration. An error left over from before does not cut it short. */
  celebrate() {
    this.done = true;
    this.doneOver = this.aiFailed() ? this.failure() : null;
  }

  /** An AI failure that arrived after the celebration began. */
  private failedSinceDone(): boolean {
    if (!this.aiFailed()) return false;
    const over = this.doneOver;
    return !over || this.failure().some((part, i) => part !== over[i]);
  }

  /** The style id to send with a rewrite: always explicit, so the worker doesn't guess. */
  styleId(): string | null {
    return this.style()?.id ?? null;
  }

  private listeners = new Set<() => void>();
  private beforeRender: (() => void) | null = null;
  private scheduled = false;

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** Measures marks before a render with dirty geometry. */
  onBeforeRender(fn: () => void) {
    this.beforeRender = fn;
  }

  private geometryDirty = false;
  invalidateGeometry() {
    this.geometryDirty = true;
    this.update();
  }

  updateView() { this.update(); }

  update() {
    if (this.doneUntil && (this.session?.paused || this.failedSinceDone())) this.done = false;
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      if (this.geometryDirty) {
        this.geometryDirty = false;
        this.beforeRender?.();
      }
      for (const fn of this.listeners) fn();
    });
  }
}

export const store = new Store();
