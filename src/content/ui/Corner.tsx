import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CATEGORIES } from '../../core/types';
import { Buddy } from '../../ui/Buddy';
import { prefersStill } from '../../ui/buddy/runner';
import { CategoryMark } from '../../ui/components';
import { closePanel, openPanel } from '../actions';
import { kindCounts, kindPhrase, leadKind, moodFor, summarize, totalOf } from '../mood';
import { store } from '../store';

const keepFocus = (e: MouseEvent) => e.preventDefault();
const PEEL_CLOSE = 180;
const GLIDE = { duration: 420, easing: 'cubic-bezier(0.3, 1.25, 0.4, 1)' };
const POP = { duration: 260, easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)' };

/**
 * The buddy in the field's corner. Its face says how the writing is going and a
 * small tag counts the suggestions. Hovering peels it out into a pill with a
 * count per kind; a kind opens the assistant filtered to it, the buddy opens Review.
 * When text comes near, it glides to a clear spot (see buddySpot) with a hop.
 */
export function Corner() {
  const s = store.session!;
  const spot = store.buddy;
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const box = useRef<HTMLDivElement>(null);
  const was = useRef(spot);

  // Moving to another spot glides from the old one; following a scroll does not. A move up
  // or down the field (to or from its top corner) would sweep over the ends of its lines, so
  // that one pops across instead.
  useLayoutEffect(() => {
    const from = was.current;
    const el = box.current;
    if (!el || !from || !spot || from.kind === spot.kind || prefersStill()) return;
    if (Math.abs(from.top - spot.top) > spot.size * 1.5) {
      el.animate([{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'none' }], POP);
      return;
    }
    el.animate([{ transform: `translate(${from.left - spot.left}px, ${from.top - spot.top}px)` }, { transform: 'none' }], GLIDE);
  }, [spot?.kind]);
  useLayoutEffect(() => {
    was.current = spot;
  });

  if (!spot) return null;
  // Keep unfocused pages quiet: hide the corner buddy once focus leaves the field, unless the user opened the card/panel or is hovering it.
  if (!store.focused && !store.panel.open && !store.card && !open) return null;

  const counts = kindCounts(s.suggestions);
  const total = totalOf(counts);
  const lead = leadKind(counts);
  const mood = moodFor({ paused: s.paused, busy: s.busy, counts, error: store.aiFailed(), done: store.done });
  const present = CATEGORIES.filter((c) => counts[c] > 0);

  const show = () => {
    clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), PEEL_CLOSE);
  };

  const state =
    total > 0 ? `${summarize(counts)}.` :
    mood === 'checking' ? 'Checking your writing.' :
    mood === 'asleep' ? 'Checking is paused here.' :
    mood === 'error' ? (s.ai.state === 'error' ? 'The AI check failed.' : 'The AI request failed.') :
    mood === 'done' ? 'Rewrite applied.' :
    'Nothing to fix.';
  const note =
    mood === 'checking' ? 'Checking' : mood === 'asleep' ? 'Paused here' : mood === 'error' ? (s.ai.state === 'error' ? 'AI check failed' : 'AI request failed') : mood === 'done' ? 'Rewrite applied' : 'Nothing to fix';

  return (
    <div
      ref={box}
      class="corner"
      data-surface={store.surface}
      data-open={open || undefined}
      data-short={spot.short || undefined}
      style={{ left: `${spot.left}px`, top: `${spot.top}px`, '--size': `${spot.size}px` }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocusIn={show}
      onFocusOut={hide}
    >
      <button
        type="button"
        class="buddy-btn"
        aria-label={`${state} Open the writing assistant.`}
        title={state}
        onMouseDown={keepFocus}
        onClick={() => (store.panel.open && store.panel.tab === 'review' ? closePanel() : openPanel('review', 'all'))}
      >
        <Buddy mood={mood} size={spot.size} count={total} watch={store.caret} place={spot.kind} since={mood === 'done' ? store.doneElapsed() : 0} react />
        {total > 0 && lead && (
          <span class="tag" data-kind={lead} aria-hidden="true">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {open && (
        <div class="peel" role="group" aria-label="Suggestions by kind">
          {present.length ? (
            present.map((c) => (
              <button
                type="button"
                class="peel-kind"
                aria-label={`Show ${kindPhrase(c, counts[c])}`}
                title={kindPhrase(c, counts[c])}
                onMouseDown={keepFocus}
                onClick={() => openPanel('review', c)}
              >
                <CategoryMark category={c} />
                <span>{counts[c]}</span>
              </button>
            ))
          ) : (
            <span class="peel-note">{note}</span>
          )}
        </div>
      )}
    </div>
  );
}
