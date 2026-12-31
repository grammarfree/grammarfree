import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Suggestion } from '../../core/types';
import { Buddy } from '../../ui/Buddy';
import { Button, CategoryMark, Proof } from '../../ui/components';
import {
  accept, acceptAll, addToDictionary, autoFixable, canLearn, closePanel, dismiss, expand, openSettings, reveal, turnOnAi,
} from '../actions';
import { after } from '../geometry';
import { kindCounts, moodFor } from '../mood';
import { store, type Tab } from '../store';
import { adapterFor } from '../sites';
import { HistoryTab } from './HistoryTab';
import { CheckIcon, Close } from './icons';
import { InsightsTab } from './InsightsTab';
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

const keepFocus = (e: MouseEvent) => e.preventDefault();

function selectTab(tab: Tab) {
  store.panel.tab = tab;
  store.update();
}

/** The header's one line: how many suggestions there are, or how the check is going. */
function headline(): string {
  const session = store.session;
  if (!session) return 'Ready when you are';
  const n = session.suggestions.length;
  if (n) return n === 1 ? '1 suggestion' : `${n} suggestions`;
  if (session.busy) return 'Reading what you wrote…';
  if (session.paused && session.foreign) return 'I can only read English here';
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

  const mood = session ? moodFor({ paused: session.paused, busy: session.busy, counts: kindCounts(session.suggestions), error: store.aiFailed(), done: store.done }) : 'clear';
  return (
    <aside ref={ref} class="panel" aria-label="Writing assistant">
      <header class="panel-head">
        <Buddy mood={mood} size={30} />
        <p class="panel-summary" aria-live="polite">{headline()}</p>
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
      {session && <Status tab={tab} />}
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
        Done <span class="done-n">{n}</span>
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
    ) : session.paused && session.foreign ? (
      <Empty art={<Buddy mood="asleep" size={56} />} title="Not in English" body="On-device checks only know English. Turn on an AI provider in settings to check other languages." />
    ) : (
      <Empty art={<Buddy mood="clear" size={56} />} title="All clear" body="Everything checked so far reads well. Want a different feel? Try Rewrite for tone or length." />
    );
  }
  const list = all;
  const canEdit = adapterFor()?.id !== 'docs';
  const fixable = canEdit ? autoFixable(all) : [];
  const expanded = store.panel.expanded === null ? list[0]?.id : store.panel.expanded;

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
        if (s.replacements.length && canEdit) return void after(accept(s.id), () => refocus(index));
        if (!s.replacements.length) dismiss(s.id);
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
      {!canEdit && <p class="hint note-docs">Google Docs is read-only here for now, so make these changes in your document.</p>}
      <ul class="rows" ref={listRef} aria-label="Suggestions">
        {list.map((s, i) => (
          <Row key={s.id} s={s} open={s.id === expanded} tabbable={s.id === expanded} text={session.text} onKey={(e) => onKey(e, s, i)} />
        ))}
      </ul>
      {fixable.length >= 2 && (
        <div class="fix-all">
          <Button variant="quiet" size="sm" onClick={() => acceptAll()}>
            Fix {fixable.length} spelling and grammar mistakes
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * One suggestion: its kind's mark and the change, in place. Opening it adds why, and
 * every way to act on it. Closed rows keep Accept and Dismiss on hover and focus.
 */
function Row(props: { s: Suggestion; open: boolean; tabbable: boolean; text: string; onKey: (e: KeyboardEvent) => void }) {
  const { s, open, text } = props;
  const [primary, ...alts] = s.replacements;
  const canEdit = adapterFor()?.id !== 'docs';
  const fixes = canEdit && primary !== undefined;
  const mark = (on: boolean) => {
    store.highlight = on ? s.id : store.panel.expanded || null;
    store.update();
  };
  // A row with no fix already names the problem; one with a fix says why only once opened.
  const why = s.explanation && s.explanation !== s.title ? s.explanation : primary !== undefined ? s.title : '';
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
          <span class="row-text">
            <Proof inline context={false} text={text} start={s.start} end={s.end} replacement={primary} category={s.category} />
            {primary === undefined ? <span class="row-title">{s.title}</span> : <span class="gf-visually-hidden">{`, ${s.title}`}</span>}
          </span>
        </button>
        {!open && (
          <div class="row-acts">
            {fixes && (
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
        )}
      </div>
      {open && (
        <div class="row-detail">
          {(why || canLearn(s)) && (
            <p class="why-text">
              {why}
              {canLearn(s) && (
                <>
                  {why && ' '}
                  <button type="button" class="more" onMouseDown={keepFocus} onClick={() => void addToDictionary(s.id)}>
                    Add to dictionary
                  </button>
                </>
              )}
            </p>
          )}
          <div class="row-do">
            {fixes && (
              <Button variant="primary" size="sm" aria-label={primary ? `Accept: replace with ${primary}` : 'Accept: remove it'} onClick={() => accept(s.id)}>
                <CheckIcon size={14} />
                {primary ? 'Accept' : 'Remove'}
              </Button>
            )}
            {canEdit && alts.map((a) => (
              <Button key={a} variant="quiet" size="sm" class="chip" aria-label={a ? `Replace with ${a}` : 'Remove it'} onClick={() => accept(s.id, a)}>
                {a || 'Remove it'}
              </Button>
            ))}
            <Button variant="ghost" size="sm" class="row-dismiss" onClick={() => dismiss(s.id)}>Dismiss</Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** The footer speaks up only when the AI check needs something: turning on, connecting, or a retry. */
function Status({ tab }: { tab: Shown }) {
  const session = store.session!;
  const ai = session.ai;
  let text: string;
  let action: ComponentChildren = null;
  switch (ai.state) {
    case 'off':
      text = 'Turn on AI for wording and tone tips.';
      action = <Button variant="ghost" size="sm" onClick={turnOnAi}>Turn on</Button>;
      break;
    case 'unconfigured':
      // Rewrite asks for an AI in its own body; saying it twice is noise.
      if (tab === 'rewrite') return null;
      text = 'Wording and tone tips need an AI.';
      action = <Button variant="ghost" size="sm" onClick={openSettings}>Connect AI</Button>;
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
      return null;
  }
  return (
    <footer class="status" data-state={ai.state} aria-live="polite">
      <span class="status-dot" aria-hidden="true" />
      <span class="status-text">{text}</span>
      {action}
    </footer>
  );
}
