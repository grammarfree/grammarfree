import { useEffect, useState } from 'preact/hooks';
import { Button, CATEGORY_LABEL, CategoryMark, Proof } from '../../ui/components';
import { undo } from '../actions';
import { after } from '../geometry';
import { canUndo, relativeTime, type HistoryEntry } from '../history';
import { store } from '../store';

const TICK_MS = 30_000;

function label(e: HistoryEntry): string {
  const kind = e.category ? CATEGORY_LABEL[e.category].toLowerCase() : '';
  switch (e.kind) {
    case 'fix':
      return kind ? `Accepted ${kind} fix` : 'Accepted a fix';
    case 'rewrite':
      return 'Rewrote text';
    case 'synonym':
      return 'Swapped in a synonym';
    case 'dismiss':
      return kind ? `Dismissed ${kind} suggestion` : 'Dismissed a suggestion';
    case 'hide':
      return e.rule ? `Turned off the “${e.before}” rule` : `Hid ${kind} suggestions on this page`;
  }
}

/** Changes made and suggestions declined on this page, newest first, with Undo and Restore. Shown in Review's Done fold. */
export function HistoryTab() {
  const [, tick] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), TICK_MS);
    return () => clearInterval(t);
  }, []);

  const list = store.history;
  if (!list.length) {
    return <p class="hint history-lede">Nothing to undo yet. Fixes you accept, text you rewrite and suggestions you dismiss land here so you can take them back. The list clears when the page reloads.</p>;
  }
  const now = Date.now();
  return (
    <>
    <p class="hint history-lede">Newest first. Undo puts your words back; Restore brings back a suggestion you dismissed.</p>
    <ul class="history" aria-label="Changes on this page">
      {list.map((e) => {
        const declined = e.kind === 'dismiss' || e.kind === 'hide';
        const tryUndo = () => {
          void after(undo(e.id), (ok) => ok || setFailed((was) => new Set(was).add(e.id)));
        };
        const lost = failed.has(e.id) || (!declined && !canUndo(e) && !e.undone);
        return (
          <li key={e.id} class="h-row" data-undone={e.undone || undefined}>
            <div class="h-meta">
              {e.category && <CategoryMark category={e.category} />}
              <span class="h-label">{label(e)}</span>
              <time class="h-time" dateTime={new Date(e.at).toISOString()}>{relativeTime(e.at, now)}</time>
            </div>
            {e.kind !== 'hide' && (e.before || e.after) && (
              <div class="h-proof">
                <Proof
                  text={e.before}
                  start={0}
                  end={e.before.length}
                  replacement={declined ? undefined : e.after}
                  category={e.category}
                  context={false}
                  maxCells={400_000}
                />
              </div>
            )}
            <div class="h-act">
              {e.undone ? (
                <span class="h-done">{declined ? 'Restored' : 'Undone'}</span>
              ) : lost ? (
                <span class="h-done">Can't undo, the text has changed since</span>
              ) : (
                <Button variant="ghost" size="sm" onClick={tryUndo}>{declined ? 'Restore' : 'Undo'}</Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
    </>
  );
}
