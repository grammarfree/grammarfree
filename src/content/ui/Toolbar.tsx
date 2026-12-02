import type { FunctionComponent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RewriteMode } from '../../core/types';
import { allStyles } from '../../core/styles';
import { Button, Proof } from '../../ui/components';
import { replaceSelection, rewriteSelection, setPageStyle, synonymsForSelection } from '../actions';
import { rangeRects } from '../geometry';
import { store } from '../store';
import { MODES } from './modes';
import { MoreIcon, Scribble, ShortenIcon, SimplifyIcon, SparkleIcon, SwapIcon } from './icons';

const keepFocus = (e: MouseEvent) => e.preventDefault();

const ICON: Partial<Record<RewriteMode, FunctionComponent>> = { improve: SparkleIcon, shorten: ShortenIcon, simplify: SimplifyIcon };
const FIRST = MODES.filter((m) => m.first);
const MORE = MODES.filter((m) => !m.first);

const GAP = 8;

const close = () => {
  store.toolbar = null;
  store.update();
};

/**
 * Rewrite tools for a selection: a light pill of actions above it, synonyms first
 * for a single word, then a card with the result.
 */
export function Toolbar() {
  const session = store.session!;
  const t = store.toolbar!;
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 320, h: 40 });
  const [ask, setAsk] = useState('');
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && (Math.abs(el.offsetWidth - size.w) > 1 || Math.abs(el.offsetHeight - size.h) > 1)) {
      setSize({ w: el.offsetWidth, h: el.offsetHeight });
    }
  });

  const rects = rangeRects(session.el, session.model, t.start, t.end);
  if (!rects.length) return null;
  const first = rects[0]!;
  const last = rects[rects.length - 1]!;
  const isMenu = t.phase === 'menu';
  // The menu sits above the selection; result cards open below it.
  const above = first.top - GAP - size.h;
  const below = last.bottom + GAP;
  const top = isMenu
    ? above >= GAP ? above : below
    : below + size.h <= innerHeight - GAP || above < GAP ? below : above;
  const anchor = isMenu ? (first.left + (rects.length > 1 ? first.right : last.right)) / 2 - size.w / 2 : first.left - 12;
  const left = Math.max(GAP, Math.min(anchor, innerWidth - size.w - GAP));
  const style = { left: `${left}px`, top: `${top}px` };

  if (isMenu) {
    const word = /^\s*[\p{L}'’-]+\s*$/u.test(t.original);
    const writing = store.style();
    return (
      <div ref={ref} class="tool-pill" role="toolbar" aria-label="Rewrite the selection" style={style}>
        <div class="tp-row">
          {word && (
            <button type="button" class="tp-btn" onMouseDown={keepFocus} onClick={() => void synonymsForSelection()}>
              <SwapIcon />
              Synonyms
            </button>
          )}
          {writing && (
            <button
              type="button"
              class="tp-btn tp-style"
              title={`Rewrite in your “${writing.name}” style`}
              onMouseDown={keepFocus}
              onClick={() => void rewriteSelection('restyle')}
            >
              <SparkleIcon />
              {writing.name}
            </button>
          )}
          {FIRST.map((m) => {
            const Icon = ICON[m.mode];
            return (
              <button type="button" class="tp-btn" onMouseDown={keepFocus} onClick={() => void rewriteSelection(m.mode)}>
                {Icon && <Icon />}
                {m.short}
              </button>
            );
          })}
          <button
            type="button"
            class="tp-btn tp-more"
            aria-expanded={t.more}
            aria-label="More ways to rewrite"
            title="More"
            onMouseDown={keepFocus}
            onClick={() => {
              store.toolbar = { ...t, more: !t.more };
              store.update();
            }}
          >
            <MoreIcon />
          </button>
        </div>
        {t.more && (
          <>
            <div class="tp-row tp-more-row">
              {MORE.map((m) => (
                <button type="button" class="tp-btn" onMouseDown={keepFocus} onClick={() => void rewriteSelection(m.mode)}>{m.short}</button>
              ))}
            </div>
            <label class="tp-style-pick">
              <span>Style</span>
              <span class="select-wrap">
                <select
                  class="select"
                  value={writing?.id ?? ''}
                  onChange={(e) => setPageStyle(e.currentTarget.value || null)}
                >
                  <option value="">None</option>
                  {allStyles(store.settings).map((x) => (
                    <option value={x.id}>{x.name}</option>
                  ))}
                </select>
              </span>
            </label>
            <form
              class="tp-ask"
              onSubmit={(e) => {
                e.preventDefault();
                if (ask.trim()) void rewriteSelection('custom', ask.trim());
              }}
            >
              <input
                class="input"
                aria-label="Say how to rewrite it"
                placeholder="Say how to rewrite it"
                value={ask}
                onInput={(e) => setAsk(e.currentTarget.value)}
              />
              <Button type="submit" variant="primary" size="sm" disabled={!ask.trim()}>Rewrite</Button>
            </form>
          </>
        )}
      </div>
    );
  }

  return (
    <div ref={ref} class="card tool-card" role="dialog" aria-label="Rewrite" style={{ ...style, width: '360px' }}>
      {t.phase === 'loading' && (
        <div class="working inline" aria-live="polite">
          <Scribble />
          <p>{t.label}</p>
        </div>
      )}
      {t.phase === 'result' && (
        <>
          <Proof text={t.original} start={0} end={t.original.length} replacement={t.result.trim()} context={false} maxCells={400_000} />
          <div class="detail-actions">
            <Button variant="primary" size="sm" onClick={() => replaceSelection(t.result)}>Replace</Button>
            <Button variant="quiet" size="sm" onClick={() => void rewriteSelection(t.mode, t.instruction)}>Try again</Button>
            <Button variant="ghost" size="sm" onClick={close}>Cancel</Button>
          </div>
        </>
      )}
      {t.phase === 'synonyms' && (
        <>
          <p class="tool-head">
            Instead of <q>{t.original.trim()}</q>
          </p>
          {t.words.length ? (
            <div class="alts">
              {t.words.map((w) => (
                <Button variant="quiet" size="sm" class="chip" onClick={() => replaceSelection(w)}>{w}</Button>
              ))}
            </div>
          ) : (
            <p class="hint">No good synonyms for this word here.</p>
          )}
          <div class="detail-actions">
            <Button variant="ghost" size="sm" onClick={close}>Close</Button>
          </div>
        </>
      )}
      {t.phase === 'error' && (
        <div role="alert">
          <p class="hint">{t.message}</p>
          <div class="detail-actions">
            <Button variant="quiet" size="sm" onClick={t.retry}>Try again</Button>
            <Button variant="ghost" size="sm" onClick={close}>Close</Button>
          </div>
        </div>
      )}
    </div>
  );
}
