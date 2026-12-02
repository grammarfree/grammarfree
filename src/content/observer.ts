import { forgetInk, isTextControl, type Field } from './geometry';
import type { FieldSession } from './session';
import { store } from './store';

/** What draws `n` on the page: the slot it is assigned to, else its parent, else a shadow root's host. */
function flatParent(n: Node): Node | null {
  return (n as Element).assignedSlot ?? n.parentNode ?? (n instanceof ShadowRoot ? n.host : null);
}

/** Whether `a` is `b` or holds it as drawn, through slots and out of shadow roots. */
export function holds(a: Node, b: Node): boolean {
  for (let n: Node | null = b; n; n = flatParent(n)) if (n === a) return true;
  return false;
}

export function observeField(el: Field, session: FieldSession, textChanged: () => void) {
  const relayout = () => store.invalidateGeometry();
  let inkForgot = 0;
  let inkTimer: ReturnType<typeof setTimeout> | undefined;

  function onScroll(e: Event) {
    if (e.target instanceof Node && e.target !== el && holds(el, e.target)) {
      // A scroller inside a rich editor (a wide code block, a table) moves words without
      // moving the field: measure them again now and then while it scrolls, and once it stops.
      const now = performance.now();
      if (now - inkForgot > 100) {
        inkForgot = now;
        forgetInk(el);
      }
      clearTimeout(inkTimer);
      inkTimer = setTimeout(() => {
        forgetInk(el);
        relayout();
      }, 120);
    }
    relayout();
  }

  const ro = new ResizeObserver(relayout);
  ro.observe(el);
  let mo: MutationObserver;
  const poll = window.setInterval(() => {
    if (!el.isConnected) relayout();
    else if (isTextControl(el) && session.sync()) textChanged();
  }, 1000);
  if (isTextControl(el)) {
    mo = new MutationObserver(records => { if (restyled(records)) relayout(); });
    mo.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'dir'], attributeOldValue: true });
  } else {
    mo = new MutationObserver((records) => {
      if (records.every(r => r.type === 'attributes') && !restyled(records)) return;
      if (records.every((r) => r.type === 'attributes' && r.attributeName === 'style')) {
        // A restyle moves the words without changing them.
        forgetInk(el);
        relayout();
        return;
      }
      if (session.sync()) textChanged();
      else {
        // The same text, rewrapped in formatting or beside a new picture, can still move.
        forgetInk(el);
        relayout();
      }
    });
    mo.observe(el, { subtree: true, childList: true, characterData: true, attributeFilter: ['class', 'style', 'dir', 'aria-label', 'data-smartmail', 'data-lexical-decorator', 'data-lexical-mention'], attributeOldValue: true });
  }
  // Scrolls inside shadow roots never reach the document: listen in each one the field
  // is drawn through, whether it sits inside one or is slotted into a component's.
  const scrolls = new AbortController();
  for (let n: Node | null = el; n; n = flatParent(n)) {
    if (n instanceof ShadowRoot) n.addEventListener('scroll', onScroll, { capture: true, passive: true, signal: scrolls.signal });
  }
  document.addEventListener('scroll', onScroll, { capture: true, passive: true, signal: scrolls.signal });
  window.addEventListener('resize', relayout, { passive: true, signal: scrolls.signal });
  return () => {
    ro.disconnect();
    mo.disconnect();
    scrolls.abort();
    clearInterval(poll);
    clearTimeout(inkTimer);
  };
}

/**
 * Whether any attribute in these records ended up changed. Editors write back the
 * same class on every caret move (ProseMirror does), which still makes a record.
 */
function restyled(records: MutationRecord[]): boolean {
  const seen = new Map<Node, Set<string>>();
  for (const r of records) {
    const name = r.attributeName;
    if (!name) continue;
    const names = seen.get(r.target) ?? new Set<string>();
    if (names.has(name)) continue;
    names.add(name);
    seen.set(r.target, names);
    if (r.oldValue !== (r.target as Element).getAttribute(name)) return true;
  }
  return false;
}
