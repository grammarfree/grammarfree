import { UNDERLINE_DROP } from '../layout';
import { store } from '../store';

/** Shift each underline's stroke a little so neighbours don't look stamped from one die. */
const strokeOffset = (id: string) => (parseInt(id.slice(-2), 36) || 0) % 16;

/** When each mark was first drawn (by session and id), so it draws in once and not on every scroll or render. */
const firstSeen = new Map<string, number>();
const DRAW_MS = 450;

/**
 * Underlines for the active field. They live in a layer the size of the field's
 * visible box with overflow hidden, so a word scrolled half out of the field is
 * cut at its edge instead of spilling over the page.
 */
export function Marks() {
  const s = store.session!;
  const box = store.box;
  if (!box) return null;
  const byId = new Map(s.suggestions.map((x) => [x.id, x]));
  const now = performance.now();
  const out = [];
  for (const [id, rects] of store.rects) {
    const sug = byId.get(id);
    if (!sug) continue;
    const key = `${s.id}:${id}`;
    let seen = firstSeen.get(key);
    if (seen === undefined) firstSeen.set(key, (seen = now));
    const drawing = now - seen < DRAW_MS;
    const active = id === store.hover || id === store.highlight;
    const drops = store.drops.get(id);
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      const drop = drops?.[i] ?? UNDERLINE_DROP;
      const left = r.left - box.left;
      const top = r.top - box.top;
      if (active) {
        out.push(
          <div
            key={`w:${id}:${i}`}
            class="wash"
            data-kind={sug.category}
            style={{ left: `${left - 2}px`, top: `${top}px`, width: `${r.width + 4}px`, height: `${r.height}px` }}
          />,
        );
      }
      out.push(
        <div
          key={`${id}:${i}`}
          class="mark"
          data-kind={sug.category}
          data-active={active || undefined}
          data-draw={drawing || undefined}
          style={{ left: `${left}px`, top: `${top + r.height + drop}px`, width: `${r.width}px`, '--ox': `${-strokeOffset(id)}px` }}
        />,
      );
    }
  }
  // Forget marks that are gone for good, keeping those only scrolled out of view.
  if (firstSeen.size > s.suggestions.length + 300) {
    const live = new Set(s.suggestions.map((x) => `${s.id}:${x.id}`));
    for (const k of firstSeen.keys()) if (!live.has(k)) firstSeen.delete(k);
  }
  return (
    <div
      class="marks"
      data-surface={store.surface}
      aria-hidden="true"
      style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` }}
    >
      {out}
    </div>
  );
}
