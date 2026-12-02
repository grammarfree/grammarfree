import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { labelForKind } from '../../core/local/map';
import { PROVIDERS } from '../../core/providers';
import { CATEGORIES, type ReviewFilter, type Suggestion } from '../../core/types';
import { Buddy } from '../../ui/Buddy';
import { Button, CATEGORY_LABEL, CategoryMark, Proof } from '../../ui/components';
import {
  accept, acceptAll, addToDictionary, autoFixable, canLearn, closePanel, dismiss, expand, openSettings, reveal, turnOnAi,
  visibleInPanel,
} from '../actions';
import { kindCounts, matchesFilter, moodFor, summarize } from '../mood';
import { store, type Tab } from '../store';
import { adapterFor } from '../sites';
import { HistoryTab } from './HistoryTab';
import { CheckIcon, Close } from './icons';
import { InsightsTab, ScoreSummary } from './InsightsTab';
import { PageGoals } from './PageGoals';
import { RewriteTab } from './RewriteTab';

type Shown = Extract<Tab, 'review' | 'rewrite' | 'insights'>;

/**
 * Three tabs. Goals live under Rewrite and the history of changes under Review, so the
 * store's 'goals' and 'history' open those tabs with that part unfolded.
 */
const TABS: { id: Shown; label: string; hint: string }[] = [
  { id: 'review', label: 'Review', hint: 'Suggestions, and what you have already done' },
  { id: 'rewrite', label: 'Rewrite', hint: 'Change the tone or length, and who it is for' },
  { id: 'insights', label: 'Insights', hint: 'How this piece reads' },
];

const shownTab = (tab: Tab): Shown => (tab === 'history' ? 'review' : tab === 'goals' ? 'rewrite' : tab);

/** Suggestions with a name of their own in the filter row, after the four kinds. */
const WRITING_FILTERS: { id: 'fact' | 'ai-tell'; label: string }[] = [
  { id: 'fact', label: 'Fact check' },
  { id: 'ai-tell', label: 'Sounds generic' },
];

/** A suggestion's own label: what Harper calls it, or the AI helper that raised it. */
export function tagOf(s: Pick<Suggestion, 'kind' | 'lint' | 'name'>): string | undefined {
  if (s.kind === 'fact') return 'Fact check';
  if (s.kind === 'ai-tell') return 'Sounds generic';
  if (s.name) return 'Name?';
  return s.lint ? labelForKind(s.lint) : undefined;
}

const keepFocus = (e: MouseEvent) => e.preventDefault();

function selectTab(tab: Tab) {
  store.panel.tab = tab;
  store.update();
}

/** The header's one line: what there is to look at, or how the check is going. */
function headline(): string {
  const session = store.session;
  if (!session) return 'Ready when you are';
  const counts = kindCounts(session.suggestions);
  const sum = summarize(counts);
  if (sum) return sum;
  if (session.busy) return 'Reading what you wrote…';
  if (session.paused) return 'Taking a break on this page';
  return session.text.trim() ? 'All clear, nicely done' : 'Start writing and I’ll look along';
}

export function Panel() {
  const ref = useRef<HTMLElement>(null);
  const session = store.session;
  const tab = shownTab(store.panel.tab);

  useEffect(() => {
    if (!store.panelFocus) return;
    store.panelFocus = false;
    ref.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  });

  const onTabKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + step + TABS.length) % TABS.length]!.id;
    selectTab(next);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`#gf-tab-${next}`)?.focus());
  };

  const n = session?.suggestions.length ?? 0;
  const mood = session ? moodFor({ paused: session.paused, busy: session.busy, counts: kindCounts(session.suggestions), error: store.aiFailed(), done: store.done }) : 'clear';
  return (
    <aside ref={ref} class="panel" aria-label="Writing assistant">
      <header class="panel-head">
        <Buddy mood={mood} size={30} />
        <div class="panel-title">
          <span class="panel-name">grammarfree</span>
          <p class="panel-summary" aria-live="polite">{headline()}</p>
        </div>
        <button type="button" class="icon-btn" aria-label="Close the writing assistant" onMouseDown={keepFocus} onClick={closePanel}>
          <Close />
        </button>
      </header>
      <div class="tabs" role="tablist" aria-label="Writing assistant" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            type="button"
            role="tab"
            id={`gf-tab-${t.id}`}
            aria-selected={t.id === tab}
            aria-controls="gf-tabpanel"
            title={t.hint}
            tabIndex={t.id === tab ? 0 : -1}
            onMouseDown={keepFocus}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
            {t.id === 'review' && n > 0 && <span class="tab-count">{n}</span>}
          </button>
        ))}
      </div>
      <div class="panel-body" role="tabpanel" id="gf-tabpanel" aria-labelledby={`gf-tab-${tab}`}>
        {!session ? (
          <>
            <Empty art={<Buddy mood="curious" size={56} />} title="Pick a text box to start" body="Click into any text box on this page and I'll look it over as you write. Nothing leaves your device for spelling and grammar." />
            {tab === 'review' && <Done open={store.panel.tab === 'history'} />}
          </>
        ) : tab === 'review' ? (
          <>
            <ScoreSummary onMore={() => selectTab('insights')} />
            <ReviewTab />
            <Done open={store.panel.tab === 'history'} />
          </>
        ) : tab === 'rewrite' ? (
          <>
            <RewriteTab key={session.id} />
            <PageGoals open={store.panel.tab === 'goals'} />
          </>
        ) : (
          <InsightsTab />
        )}
      </div>
      {session && <Status />}
    </aside>
  );
}

/** What has been done on this page, folded under the suggestions, with Undo and Restore. */
function Done({ open }: { open: boolean }) {
  const n = store.history.length;
  if (!n && !open) return null;
  return (
    <details class="fold done" open={open}>
      <summary>
        Done <span class="filter-n">{n}</span>
      </summary>
      <HistoryTab />
    </details>
  );
}

export function Empty({ title, body, art }: { title: string; body?: string; art?: ComponentChildren }) {
  return (
    <div class="empty">
      {art}
      <p class="empty-title">{title}</p>
      {body && <p class="empty-body">{body}</p>}
    </div>
  );
}

function ReviewTab() {
  const session = store.session!;
  const all = session.suggestions;
  const listRef = useRef<HTMLUListElement>(null);
  if (!session.text.trim()) {
    return <Empty art={<Buddy mood="clear" size={56} />} title="A blank page" body="Start typing and suggestions will show up here, spelling and grammar first, then clearer wording and tone." />;
  }
  if (!all.length) {
    return session.busy ? (
      <Empty art={<Buddy mood="checking" size={56} />} title="Reading your text" body="Spelling and grammar show up right away. Wording ideas follow in a moment." />
    ) : (
      <Empty art={<Buddy mood="clear" size={56} />} title="All clear" body="Everything checked so far reads well. Want a different feel? Try Rewrite for tone or length." />
    );
  }
  if (store.panel.filter !== 'all' && !all.some((s) => matchesFilter(s, store.panel.filter))) store.panel.filter = 'all';
  const filter = store.panel.filter;
  const list = visibleInPanel();
  const canEdit = adapterFor()?.id !== 'docs';
  const fixable = canEdit ? autoFixable(all) : [];
  const chips: { id: Exclude<ReviewFilter, 'all'>; n: number }[] = [
    ...CATEGORIES.map((c) => ({ id: c as Exclude<ReviewFilter, 'all'>, n: all.filter((s) => matchesFilter(s, c)).length })),
    ...WRITING_FILTERS.map((f) => ({ id: f.id, n: all.filter((s) => matchesFilter(s, f.id)).length })),
  ].filter((c) => c.n > 0);
  const expanded = store.panel.expanded === null ? list[0]?.id : store.panel.expanded;

  const setFilter = (f: typeof filter) => {
    store.panel.filter = f;
    store.panel.expanded = null;
    store.update();
  };

  /** Keep keyboard focus in the list after a row goes away: on the row now at the same place. */
  const refocus = (index: number) => {
    requestAnimationFrame(() => {
      const rows = listRef.current?.querySelectorAll<HTMLElement>('.row-btn');
      if (!rows?.length) return;
      rows[Math.min(index, rows.length - 1)]!.focus();
    });
  };

  const onKey = (e: KeyboardEvent, s: Suggestion, index: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('.row-btn') ?? [])];
    const go = (i: number) => {
      e.preventDefault();
      rows[(i + rows.length) % rows.length]?.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        return go(index + 1);
      case 'ArrowUp':
        return go(index - 1);
      case 'Home':
        return go(0);
      case 'End':
        return go(rows.length - 1);
      case 'Enter':
        e.preventDefault();
        if (s.replacements.length && canEdit) accept(s.id);
        else if (!s.replacements.length) dismiss(s.id);
        return refocus(index);
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        dismiss(s.id);
        return refocus(index);
    }
  };

  return (
    <>
      <div class="review-head">
        {chips.length > 1 && (
          <div class="filters" role="group" aria-label="Show suggestions by kind">
            <button type="button" class="filter" aria-pressed={filter === 'all'} onMouseDown={keepFocus} onClick={() => setFilter('all')}>
              All <span class="filter-n">{all.length}</span>
            </button>
            {chips.map(({ id, n }) => (
              <button type="button" class="filter" aria-pressed={filter === id} data-filter={id} onMouseDown={keepFocus} onClick={() => setFilter(id)}>
                {id !== 'fact' && id !== 'ai-tell' && <CategoryMark category={id} />}
                {id === 'fact' ? 'Fact check' : id === 'ai-tell' ? 'Sounds generic' : CATEGORY_LABEL[id]} <span class="filter-n">{n}</span>
              </button>
            ))}
          </div>
        )}
        {fixable.length >= 2 && (
          <Button variant="primary" size="sm" onClick={() => acceptAll()}>
            Fix {fixable.length} mistakes
          </Button>
        )}
      </div>
      {!canEdit && <p class="hint note-docs">Google Docs is read-only here for now, so make these changes in your document.</p>}
      <ul class="rows" ref={listRef} aria-label="Suggestions">
        {list.map((s, i) => (
          <Row key={s.id} s={s} open={s.id === expanded} tabbable={s.id === expanded} text={session.text} onKey={(e) => onKey(e, s, i)} />
        ))}
      </ul>
      <p class="hint keys foot">
        {canEdit && <><kbd>Enter</kbd> accept </>} <kbd>Del</kbd> dismiss <kbd>↑</kbd> <kbd>↓</kbd> move <kbd>Esc</kbd> close
      </p>
    </>
  );
}

function Row(props: { s: Suggestion; open: boolean; tabbable: boolean; text: string; onKey: (e: KeyboardEvent) => void }) {
  const { s, open, text } = props;
  const [primary, ...alts] = s.replacements;
  const canEdit = adapterFor()?.id !== 'docs';
  const mark = (on: boolean) => {
    store.highlight = on ? s.id : store.panel.expanded || null;
    store.update();
  };
  return (
    <li class="row" data-open={open || undefined} data-kind={s.category} onMouseEnter={() => mark(true)} onMouseLeave={() => mark(false)}>
      <div class="row-main">
        <button
          type="button"
          class="row-btn"
          aria-expanded={open}
          aria-keyshortcuts="Enter Delete"
          tabIndex={props.tabbable ? 0 : -1}
          onMouseDown={keepFocus}
          onClick={() => expand(open ? '' : s.id)}
          onKeyDown={props.onKey}
          onFocus={() => {
            mark(true);
            reveal(s.id);
          }}
          onBlur={() => mark(false)}
        >
          <CategoryMark category={s.category} />
          <span class="row-head">
            <span class="row-title">{s.title}</span>
            {tagOf(s) && <span class="row-tag">{tagOf(s)}</span>}
          </span>
          <Proof inline context={false} text={text} start={s.start} end={s.end} replacement={primary} category={s.category} />
        </button>
        <div class="row-acts">
          {canEdit && primary !== undefined && (
            <button
              type="button"
              class="icon-btn row-ok"
              aria-label={primary ? `Accept: replace with ${primary}` : 'Accept: remove it'}
              title="Accept"
              tabIndex={-1}
              onMouseDown={keepFocus}
              onClick={() => accept(s.id)}
            >
              <CheckIcon />
            </button>
          )}
          <button
            type="button"
            class="icon-btn row-no"
            aria-label="Dismiss"
            title="Dismiss"
            tabIndex={-1}
            onMouseDown={keepFocus}
            onClick={() => dismiss(s.id)}
          >
            <Close />
          </button>
        </div>
      </div>
      {open && (
        <div class="row-detail">
          <Proof text={text} start={s.start} end={s.end} replacement={primary} category={s.category} />
          {s.explanation && <p class="why-text">{s.explanation}</p>}
          {((canEdit && alts.length > 0) || canLearn(s)) && (
            <div class="alts">
              {canEdit && alts.length > 0 && <span>Or use</span>}
              {canEdit && alts.map((a) => (
                <Button key={a} variant="quiet" size="sm" class="chip" onClick={() => accept(s.id, a)}>
                  {a || 'Remove it'}
                </Button>
              ))}
              {canLearn(s) && (
                <Button variant="ghost" size="sm" onClick={() => void addToDictionary(s.id)}>Add to dictionary</Button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Status() {
  const session = store.session!;
  const ai = session.ai;
  const label = PROVIDERS[store.settings.provider.kind].label;
  let text: string;
  let action: ComponentChildren = null;
  switch (ai.state) {
    case 'off':
      text = 'Spelling and grammar are checked on this device. Turn on AI for clarity and tone.';
      action = <Button variant="ghost" size="sm" onClick={turnOnAi}>Turn on</Button>;
      break;
    case 'unconfigured':
      text = 'Want clearer wording and tone tips? Connect an AI provider in settings.';
      action = <Button variant="ghost" size="sm" onClick={openSettings}>Connect AI</Button>;
      break;
    case 'checking':
      text = `${label} is reading your text…`;
      break;
    case 'done':
      text = `All checked with ${label}`;
      break;
    case 'error':
      text = ai.message;
      action = (
        <>
          <Button variant="quiet" size="sm" onClick={() => session.recheck()}>Try again</Button>
          <Button variant="ghost" size="sm" onClick={openSettings}>Settings</Button>
        </>
      );
      break;
    default:
      text = `AI suggestions from ${label}`;
  }
  return (
    <footer class="status" data-state={ai.state} aria-live="polite">
      <span class="status-dot" aria-hidden="true" />
      <span class="status-text">{text}</span>
      {action}
    </footer>
  );
}
