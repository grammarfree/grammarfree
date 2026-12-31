/*
  The lab's menu bar. Click a title to open its menu, then move between menus by hovering or with
  the arrow keys. Enter or a click runs an item; Escape closes the menu and returns to where you were.
*/

import { Icon } from '../icons';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatHint, nextEnabled, type Menu } from './menus';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [cur, setCur] = useState(-1);
  const bar = useRef<HTMLDivElement>(null);
  /** Where focus was when the menu opened, so closing gives it back. */
  const prev = useRef<HTMLElement | null>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const pop = useRef<HTMLDivElement>(null);

  const show = (m: number, first = false) => {
    if (open === null) prev.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(m);
    setCur(first ? nextEnabled(menus[m]!.items, -1, 1) : -1);
  };
  const close = (restore = true) => {
    setOpen(null);
    setCur(-1);
    if (restore) {
      const back = prev.current;
      if (back && back.isConnected) back.focus({ preventScroll: true });
      else (document.activeElement as HTMLElement | null)?.blur?.();
    }
  };

  useEffect(() => {
    if (open === null) return;
    // No row chosen yet (a click opened the menu): the menu itself takes focus, so arrows and Escape
    // act on the menu instead of the text field that had focus before.
    (cur < 0 ? pop.current : rows.current[cur])?.focus({ preventScroll: true });
  }, [open, cur]);

  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);

  const key = (e: KeyboardEvent) => {
    if (open === null) return;
    const items = menus[open]!.items;
    const move = (m: number) => show((m + menus.length) % menus.length, true);
    switch (e.key) {
      case 'ArrowDown':
        setCur(nextEnabled(items, cur, 1));
        break;
      case 'ArrowUp':
        setCur(nextEnabled(items, cur < 0 ? 0 : cur, -1));
        break;
      case 'Home':
        setCur(nextEnabled(items, -1, 1));
        break;
      case 'End':
        setCur(nextEnabled(items, items.length, -1));
        break;
      case 'ArrowRight':
        move(open + 1);
        break;
      case 'ArrowLeft':
        move(open - 1);
        break;
      case 'Escape':
        close();
        break;
      case 'Tab':
        close(false);
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div class="mb" role="menubar" aria-label="Lab menu" ref={bar} onKeyDown={key}>
      {menus.map((m, i) => (
        <div key={m.id} class="mb-menu">
          <button
            type="button"
            class="mb-title"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            data-open={open === i || undefined}
            data-testid={`menu-${m.id}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (open === i ? close() : show(i))}
            onMouseEnter={() => open !== null && open !== i && show(i)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                show(i, true);
              } else if (open === null && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
                e.preventDefault();
                const next = bar.current?.querySelectorAll<HTMLButtonElement>('.mb-title')[(i + (e.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length];
                next?.focus();
              }
            }}
          >
            {m.label}
          </button>
          {open === i && (
            <div class="mb-pop" role="menu" aria-label={m.label} tabIndex={-1} ref={pop} data-testid={`menu-${m.id}-pop`}>
              {m.items.map((it, j) =>
                it.kind === 'sep' ? (
                  <div key={j} class="mb-sep" role="separator" />
                ) : it.kind === 'label' ? (
                  <div key={j} class="mb-label" role="presentation">{it.label}</div>
                ) : (
                  <button
                    key={j}
                    type="button"
                    ref={(el) => {
                      rows.current[j] = el;
                    }}
                    class="mb-item"
                    role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={it.checked === undefined ? undefined : it.checked}
                    aria-disabled={it.disabled || undefined}
                    tabIndex={-1}
                    data-cur={j === cur || undefined}
                    onMouseMove={() => !it.disabled && j !== cur && setCur(j)}
                    onClick={() => {
                      if (it.disabled) return;
                      close();
                      it.run();
                    }}
                  >
                    <span class="mb-check" aria-hidden="true">{it.checked && <Icon name="check" size={12} />}</span>
                    <span class="mb-text">{it.label}</span>
                    {it.hint && <span class="mb-hint">{formatHint(it.hint, MAC)}</span>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
