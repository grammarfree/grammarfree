import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Buddy } from '../../ui/Buddy';
import { prefersStill } from '../../ui/buddy/runner';
import { closePanel, openPanel } from '../actions';
import { kindCounts, leadKind, moodFor, summarize, totalOf } from '../mood';
import { store } from '../store';

const keepFocus = (e: MouseEvent) => e.preventDefault();
const LEAVE = 180;
const GLIDE = { duration: 420, easing: 'cubic-bezier(0.3, 1.25, 0.4, 1)' };
const POP = { duration: 260, easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)' };

/**
 * The buddy in the field's corner. Its face says how the writing is going and a
 * small tag on its top corner counts the suggestions. Clicking it opens Review.
 * When text comes near, it glides to a clear spot (see buddySpot) with a hop.
 */
export function Corner() {
  const s = store.session!;
  const spot = store.buddy;
  const [hover, setHover] = useState(false);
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
  if (!store.focused && !store.panel.open && !store.card && !hover) return null;

  const counts = kindCounts(s.suggestions);
  const total = totalOf(counts);
  const lead = leadKind(counts);
  const mood = moodFor({ paused: s.paused, busy: s.busy, counts, error: store.aiFailed(), done: store.done });

  const show = () => {
    clearTimeout(timer.current);
    setHover(true);
  };
  const hide = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(false), LEAVE);
  };

  const state =
    total > 0 ? `${summarize(counts)}.` :
    mood === 'checking' ? 'Checking your writing.' :
    mood === 'asleep' && s.foreign ? 'On-device checks only know English.' :
    mood === 'asleep' ? 'Checking is paused here.' :
    mood === 'error' ? (s.ai.state === 'error' ? 'The AI check failed.' : 'The AI request failed.') :
    mood === 'done' ? 'Rewrite applied.' :
    'Nothing to fix.';

  return (
    <div
      ref={box}
      class="corner"
      data-surface={store.surface}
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
    </div>
  );
}
