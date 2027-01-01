import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button, CATEGORY_LABEL, CategoryMark, Proof } from '../../ui/components';
import {
  accept, addToDictionary, alike, canLearn, dismiss, dismissAllLike, hideKind, openInAssistant, reportFalsePositive, reveal, stepCard,
  turnOffRule, undoFromPill,
} from '../actions';
import { isUnknownWord, labelForKind, ruleName } from '../../core/local/map';
import { placeAtWord } from '../layout';
import { isConfigured, send } from '../../core/storage';
import { store } from '../store';
import { CheckIcon, ChevronIcon, Close, MoreIcon } from './icons';

export const CARD_WIDTH = 312;
const MINIMAL_WIDTH = 264;
const MAX_ALTS = 3;
/** Explanations up to this long are shown whole; longer ones start with their first sentence. */
const SHORT_REASON = 160;

const keepFocus = (e: MouseEvent) => e.preventDefault();

/**
 * After a keyboard accept or dismiss: on to the next suggestion in the text, with
 * focus in its card, or back to typing when none is left.
 */
function onward(done: { id: string; start: number }, act: () => void | boolean | Promise<boolean>) {
  const result = act();
  if (result instanceof Promise) void result.then((ok) => ok && next(done));
  else if (result !== false) next(done);
}

function next(done: { id: string; start: number }) {
  const left = (store.session?.suggestions ?? []).filter((x) => x.id !== done.id);
  const next = left.find((x) => x.start >= done.start) ?? left[0];
  if (!next) {
    store.session?.el.focus({ preventScroll: true });
    return;
  }
  reveal(next.id);
  store.card = { id: next.id, focus: true };
  store.highlight = next.id;
  store.update();
}

/** The first sentence of an explanation, for the start of a long reason. */
export function firstSentence(text: string): string {
  const t = text.trim();
  const m = t.match(/^.+?[.!?](?=\s|$)/s);
  return (m ? m[0] : t).trim();
}

/** A surface's size, kept in state so placement can use it on the next render. */
function useSize(initial: { w: number; h: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && (Math.abs(el.offsetWidth - size.w) > 1 || Math.abs(el.offsetHeight - size.h) > 1)) {
      setSize({ w: el.offsetWidth, h: el.offsetHeight });
    }
  });
  return [ref, size] as const;
}

/**
 * The card for a flagged word, right under it so the fix is a short move away:
 * the kind and title, the change itself in its sentence, the buttons (Accept,
 * any alternatives, Dismiss), then the reason in full. Pointing at an
 * alternative shows it in the sentence before it is picked.
 */
export function Card({ id }: { id: string }) {
  const session = store.session!;
  // A card can re-render on its own state after it was closed or replaced; it then shows nothing.
  const current = store.card?.id === id;
  const detail = store.settings.cardDetail ?? 'compact';
  const [expanded, setExpanded] = useState(detail === 'detailed');
  const [ref, size] = useSize({ w: CARD_WIDTH, h: 120 });
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [keys, setKeys] = useState(false);
  const s = session.suggestions.find((x) => x.id === id);
  const rects = store.rects.get(id);
  const r = rects?.[0];
  const rLast = rects?.[rects.length - 1];

  useEffect(() => {
    setExpanded(detail === 'detailed');
    setMore(false);
    setMenu(false);
  }, [id, detail]);

  // Opened from the keyboard: take focus, on the main button.
  useEffect(() => {
    if (!store.card?.focus || !ref.current || !current) return;
    store.card.focus = false;
    ref.current.querySelector<HTMLElement>('.accept, .card-actions .gf-btn')?.focus({ preventScroll: true });
  });

  if (!current || !s || !r || !rLast) {
    // After an edit or a scroll the word can be out of layout for a frame. If the
    // keyboard was in this card, it comes back to it when the word does.
    const root = ref.current?.getRootNode() as ShadowRoot | Document | undefined;
    if (current && ref.current?.contains(root?.activeElement ?? null)) store.card!.focus = true;
    return null;
  }

  const onKey = (e: KeyboardEvent) => {
    if (menu || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement;
    const step = (dir: 1 | -1) => {
      e.preventDefault();
      stepCard(dir);
    };
    switch (e.key) {
      case 'Enter':
        // Enter on an alternative or the More link picks that; anywhere else it accepts.
        if (target.matches('.chip, .more, .icon-btn')) return;
        e.preventDefault();
        if (target.matches('.dismiss')) return onward(s, () => dismiss(id));
        return onward(s, () => (primary === undefined ? dismiss(id) : accept(id)));
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        return onward(s, () => dismiss(id));
      case 'Tab':
        return step(e.shiftKey ? -1 : 1);
      case 'ArrowDown':
        return step(1);
      case 'ArrowUp':
        return step(-1);
      case 'ArrowRight':
      case 'ArrowLeft': {
        // Left and right move between the card's buttons, then More and the actions menu.
        const buttons = [...(ref.current?.querySelectorAll<HTMLElement>('.card-actions button, .reason .more, .card-head .icon-btn') ?? [])];
        const i = buttons.indexOf(target);
        if (i < 0) return;
        e.preventDefault();
        buttons[(i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }
    }
  };

  const [primary, ...alts] = s.replacements;
  const isMinimal = detail === 'minimal' && !expanded && primary !== undefined;
  const showFull = expanded || detail === 'detailed' || primary === undefined;
  const cardWidth = isMinimal ? MINIMAL_WIDTH : CARD_WIDTH;
  const p = placeAtWord(r, { w: cardWidth, h: size.h }, { w: innerWidth, h: innerHeight }, undefined, undefined, rLast, store.box ?? undefined);
  const explanation = s.explanation.trim();
  const opening = firstSentence(explanation);
  const long = explanation.length > SHORT_REASON && opening.length < explanation.length;
  const label = s.kind === 'fact' ? 'Fact check' : s.kind === 'ai-tell' ? 'Sounds generic' : CATEGORY_LABEL[s.category];
  // The offline tell has no rewrite; with no provider connected the card says how to get one.
  const needsProvider = s.kind === 'ai-tell' && s.source === 'local' && !isConfigured(store.settings);
  const previewing = (a: string) => ({
    onMouseEnter: () => setPreview(a),
    onMouseLeave: () => setPreview(null),
    onFocus: () => setPreview(a),
    onBlur: () => setPreview(null),
  });
  const fromMenu = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };
  const similar = alike(s).length;
  const learnable = canLearn(s);
  // Add to dictionary lives in one place: a line on the card for a word that may be a
  // name or a term of yours (spelling), otherwise the actions menu.
  const inlineLearn = learnable && (!!s.name || !!s.repeats || isUnknownWord(s));
  const word = s.original.trim();
  const learnLead = s.name ? 'A name?' : s.repeats ? `Used ${s.repeats} times.` : 'Not a typo?';
  const shownFix = preview ?? primary;
  // How the keyboard gets in: Tab only for a card the user clicked open, else the shortcut, if Chrome gave us one.
  const wayIn = store.card?.clicked ? 'Tab' : store.settings.cardShortcut;
  const canToggleDetail = detail !== 'detailed' && primary !== undefined;

  const menuEl = menu && (
    <div class="menu" role="menu" aria-label="More actions">
      {learnable && (!inlineLearn || !showFull) && (
        <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => void addToDictionary(id))}>
          Add “{word}” to dictionary
        </button>
      )}
      <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => openInAssistant(id))}>
        Open in assistant
      </button>
      {similar > 1 && (
        <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => dismissAllLike(id))}>
          Dismiss all {similar} like this
        </button>
      )}
      <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => hideKind(s.category))}>
        Hide {label.toLowerCase()} suggestions on this page
      </button>
      {s.rule && (
        <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => turnOffRule(id))}>
          Turn off the “{ruleName(s.rule)}” rule everywhere
        </button>
      )}
      <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => reportFalsePositive(id))}>
        Report as wrong
      </button>
    </div>
  );

  return (
    <div
      ref={ref}
      class="card"
      data-density={isMinimal ? 'minimal' : showFull ? 'detailed' : 'compact'}
      role="dialog"
      aria-label={`${label}: ${s.title}`}
      aria-keyshortcuts="Enter Delete Tab Escape"
      data-side={p.side}
      style={{
        left: `${p.left}px`,
        top: `${p.top}px`,
        width: isMinimal ? 'auto' : `${CARD_WIDTH}px`,
        maxWidth: `${CARD_WIDTH}px`,
        transformOrigin: `${p.originX}px ${p.side === 'below' ? '0' : '100%'}`,
      }}
      onKeyDown={onKey}
      onFocusIn={() => setKeys(true)}
      onFocusOut={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node | null)) setKeys(false);
      }}
    >
      {isMinimal ? (
        <div class="card-mini">
          <CategoryMark category={s.category} />
          <Button
            variant="primary"
            size="sm"
            class="accept mini-fix"
            aria-label={primary ? `Accept: replace with ${primary}` : `Accept: remove ${word}`}
            onClick={() => accept(id)}
          >
            <CheckIcon size={13} />
            <span>{primary || `Remove “${word}”`}</span>
          </Button>
          <button
            type="button"
            class="icon-btn dismiss"
            aria-label="Dismiss"
            title="Dismiss"
            onMouseDown={keepFocus}
            onClick={() => dismiss(id)}
          >
            <Close size={14} />
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Show details"
            title="Show details"
            aria-expanded={false}
            onMouseDown={keepFocus}
            onClick={() => setExpanded(true)}
          >
            <ChevronIcon />
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="More actions"
            aria-haspopup="menu"
            aria-expanded={menu}
            onMouseDown={keepFocus}
            onClick={() => setMenu(!menu)}
          >
            <MoreIcon />
          </button>
          {menuEl}
        </div>
      ) : (
        <>
          <div class="card-head">
            <CategoryMark category={s.category} />
            <h3 class="card-title">{s.title}</h3>
            {showFull && s.lint && <span class="card-lint">{labelForKind(s.lint)}</span>}
            {canToggleDetail && (
              <button
                type="button"
                class="icon-btn"
                aria-label={expanded ? 'Show less' : 'Show details'}
                title={expanded ? 'Show less' : 'Show details'}
                aria-expanded={expanded}
                onMouseDown={keepFocus}
                onClick={() => setExpanded(!expanded)}
              >
                <ChevronIcon up={expanded} />
              </button>
            )}
            <button
              type="button"
              class="icon-btn"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menu}
              onMouseDown={keepFocus}
              onClick={() => setMenu(!menu)}
            >
              <MoreIcon />
            </button>
            {menuEl}
          </div>

          {showFull ? (
            <div class="card-proof">
              <Proof text={session.text} start={s.start} end={s.end} replacement={shownFix} category={s.category} />
            </div>
          ) : (
            <p class="card-diff-mini" data-kind={s.category}>
              <del>{s.original}</del>
              <span class="card-arrow" aria-hidden="true">→</span>
              {shownFix ? <ins>{shownFix}</ins> : <span class="card-remove-tag">remove</span>}
            </p>
          )}

          <div class="card-actions">
            {primary === undefined ? (
              <>
                {needsProvider && (
                  <Button variant="primary" size="sm" onClick={() => void send({ type: 'open-settings' })}>Connect an AI</Button>
                )}
                <Button variant={needsProvider ? 'ghost' : 'primary'} size="sm" class="dismiss" onClick={() => dismiss(id)}>
                  Dismiss
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  class="accept"
                  aria-label={primary ? `Accept: replace with ${primary}` : `Accept: remove ${word}`}
                  onClick={() => accept(id)}
                  onMouseEnter={() => setPreview(null)}
                  onFocus={() => setPreview(null)}
                >
                  <CheckIcon size={14} />
                  {primary ? 'Accept' : 'Remove'}
                </Button>
                {alts.slice(0, showFull ? MAX_ALTS : 1).map((a) => (
                  <Button
                    key={a}
                    variant="quiet"
                    size="sm"
                    class="chip"
                    title={a || undefined}
                    aria-label={a ? `Replace with ${a}` : `Remove ${word}`}
                    onClick={() => accept(id, a)}
                    {...previewing(a)}
                  >
                    {a || 'Remove it'}
                  </Button>
                ))}
                <Button variant="ghost" size="sm" class="dismiss" onClick={() => dismiss(id)}>Dismiss</Button>
              </>
            )}
          </div>

          {showFull && inlineLearn && (
            <p class="card-word">
              {learnLead}{' '}
              <button type="button" class="more" onMouseDown={keepFocus} onClick={() => void addToDictionary(id)}>
                Add “{word}” to your dictionary
              </button>
            </p>
          )}

          {showFull && explanation && (
            <p class="reason">
              {long && !more ? opening : explanation}
              {long && (
                <>
                  {' '}
                  <button type="button" class="more" aria-expanded={more} onMouseDown={keepFocus} onClick={() => setMore(!more)}>
                    {more ? 'Less' : 'More'}
                  </button>
                </>
              )}
            </p>
          )}

          {/* Once the keyboard is in the card, aria-keyshortcuts on the dialog says the same to a screen reader. */}
          {keys ? (
            <p class="card-keys" aria-hidden="true">
              <kbd>Enter</kbd> accept <kbd>Del</kbd> dismiss <kbd>Tab</kbd> next <kbd>Esc</kbd> close
            </p>
          ) : wayIn && (
            <p class="card-keys"><kbd>{wayIn}</kbd> to use the keyboard</p>
          )}
        </>
      )}
    </div>
  );
}

/** What's left where a card was after a dismissal ("Dismissed" with Undo) or a failed action, for a few seconds. */
export function PillNote() {
  const p = store.pill!;
  const [ref, size] = useSize({ w: 200, h: 34 });
  const at = p.anchor && placeAtWord(p.anchor, size, { w: innerWidth, h: innerHeight });
  return (
    <div
      ref={ref}
      class="pill"
      data-tone={p.tone}
      role="status"
      style={at ? { left: `${at.left}px`, top: `${at.top}px`, transformOrigin: `${at.originX}px ${at.side === 'below' ? '0' : '100%'}` } : { right: '20px', bottom: '24px' }}
    >
      <span class="pill-text">
        {p.lead}
        {p.word && (
          <>
            {' '}
            <b>{p.word}</b>
          </>
        )}
      </span>
      {p.entry !== undefined && (
        <button type="button" class="pill-undo" onMouseDown={keepFocus} onClick={undoFromPill}>
          Undo
        </button>
      )}
    </div>
  );
}
