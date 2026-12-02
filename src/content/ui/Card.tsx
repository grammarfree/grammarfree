import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button, CATEGORY_LABEL, CategoryMark, Proof } from '../../ui/components';
import {
  accept, addToDictionary, alike, canLearn, dismiss, dismissAllLike, hideKind, openInAssistant, reportFalsePositive, reveal, stepCard,
  undoFromPill,
} from '../actions';
import { isUnknownWord, labelForKind } from '../../core/local/map';
import { placeAtWord } from '../layout';
import { isConfigured, send } from '../../core/storage';
import { store } from '../store';
import { CheckIcon, MoreIcon } from './icons';

export const CARD_WIDTH = 336;
const MAX_ALTS = 3;
/** Explanations up to this long are shown whole; longer ones start with their first sentence. */
const SHORT_REASON = 160;

const keepFocus = (e: MouseEvent) => e.preventDefault();

/**
 * After a keyboard accept or dismiss: on to the next suggestion in the text, with
 * focus in its card, or back to typing when none is left.
 */
function onward(done: { id: string; start: number }, act: () => void | boolean) {
  if (act() === false) return;
  const left = (store.session?.suggestions ?? []).filter((x) => x.id !== done.id);
  const next = left.find((x) => x.start >= done.start) ?? left[0];
  if (!next) {
    store.session?.el.focus({ preventScroll: true });
    return;
  }
  reveal(next.id);
  store.card = { id: next.id };
  store.highlight = next.id;
  store.cardFocus = true;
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
  const [ref, size] = useSize({ w: CARD_WIDTH, h: 160 });
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [keys, setKeys] = useState(false);
  const s = session.suggestions.find((x) => x.id === id);
  const rects = store.rects.get(id);
  const r = rects?.[0];
  const rLast = rects?.[rects.length - 1];

  // Opened from the keyboard: take focus, on the main button.
  useEffect(() => {
    if (!store.cardFocus || !ref.current || !current) return;
    store.cardFocus = false;
    ref.current.querySelector<HTMLElement>('.accept, .card-actions .gf-btn')?.focus({ preventScroll: true });
  });

  if (!current || !s || !r || !rLast) {
    // After an edit or a scroll the word can be out of layout for a frame. If the
    // keyboard was in this card, it comes back to it when the word does.
    const root = ref.current?.getRootNode() as ShadowRoot | Document | undefined;
    if (current && ref.current?.contains(root?.activeElement ?? null)) store.cardFocus = true;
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

  const p = placeAtWord(r, { w: CARD_WIDTH, h: size.h }, { w: innerWidth, h: innerHeight }, undefined, undefined, rLast, store.box ?? undefined);
  const [primary, ...alts] = s.replacements;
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

  return (
    <div
      ref={ref}
      class="card"
      role="dialog"
      aria-label={`${label}: ${s.title}`}
      aria-keyshortcuts="Enter Delete Tab Escape"
      data-side={p.side}
      style={{ left: `${p.left}px`, top: `${p.top}px`, width: `${CARD_WIDTH}px`, transformOrigin: `${p.originX}px ${p.side === 'below' ? '0' : '100%'}` }}
      onKeyDown={onKey}
      onFocusIn={() => setKeys(true)}
      onFocusOut={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node | null)) setKeys(false);
      }}
    >
      <div class="card-head">
        <CategoryMark category={s.category} />
        <h3 class="card-title">{s.title}</h3>
        {s.lint && <span class="card-lint">{labelForKind(s.lint)}</span>}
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
        {menu && (
          <div class="menu" role="menu" aria-label="More actions">
            {learnable && !inlineLearn && (
              <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => void addToDictionary(id))}>
                Add to dictionary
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
            <button type="button" role="menuitem" onMouseDown={keepFocus} onClick={fromMenu(() => reportFalsePositive(id))}>
              Report as wrong
            </button>
          </div>
        )}
      </div>

      <div class="card-proof">
        <Proof text={session.text} start={s.start} end={s.end} replacement={preview ?? primary} category={s.category} />
      </div>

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
              class="accept"
              aria-label={primary ? `Accept: replace with ${primary}` : `Accept: remove ${word}`}
              onClick={() => accept(id)}
              // The sentence shows what Accept will do, even with an alternative still focused.
              onMouseEnter={() => setPreview(null)}
              onFocus={() => setPreview(null)}
            >
              <CheckIcon size={14} />
              {primary ? 'Accept' : 'Remove'}
            </Button>
            {alts.slice(0, MAX_ALTS).map((a) => (
              <Button
                key={a}
                variant="quiet"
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

      {inlineLearn && (
        <p class="card-word">
          {learnLead}{' '}
          <button type="button" class="more" onMouseDown={keepFocus} onClick={() => void addToDictionary(id)}>
            Add “{word}” to your dictionary
          </button>
        </p>
      )}

      {explanation && (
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

      {/* Shown once the keyboard is in the card; aria-keyshortcuts on the dialog says the same to a screen reader. */}
      {keys && (
        <p class="card-keys" aria-hidden="true">
          <kbd>Enter</kbd> accept <kbd>Del</kbd> dismiss <kbd>Tab</kbd> next <kbd>Esc</kbd> close
        </p>
      )}
    </div>
  );
}

/** What's left where a card was: "Changed to library" with Undo, for a few seconds. */
export function PillNote() {
  const p = store.pill!;
  const [ref, size] = useSize({ w: 200, h: 34 });
  const at = placeAtWord(p.anchor, size, { w: innerWidth, h: innerHeight });
  return (
    <div
      ref={ref}
      class="pill"
      data-tone={p.tone}
      role="status"
      style={{ left: `${at.left}px`, top: `${at.top}px`, transformOrigin: `${at.originX}px ${at.side === 'below' ? '0' : '100%'}` }}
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
