import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ComponentChildren;
  badge?: string;
  group?: string;
}

export interface SelectProps<T extends string = string> {
  id?: string;
  value: T;
  options: readonly SelectOption<T>[];
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
  align?: 'left' | 'right';
  onChange: (v: T) => void;
}

/**
 * Custom accessible dropdown menu — replaces native OS `<select>` popups across
 * extension pages, the toolbar popup, and the in-page Shadow DOM panel.
 */
export function Select<T extends string>(props: SelectProps<T>) {
  const { id, value, options, placeholder = 'Choose…', ariaLabel, compact, align = 'left', onChange } = props;
  const uid = useId();
  const listId = `${uid}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dir, setDir] = useState<'down' | 'up'>('down');
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)));

  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const idx = options.findIndex((o) => o.value === value);
    setActive(idx >= 0 ? idx : 0);
  }, [open, value, options]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const estHeight = Math.min(260, options.length * 36 + 24);
    setDir(spaceBelow < estHeight && spaceAbove > spaceBelow ? 'up' : 'down');
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: Event) => {
      const path = e.composedPath?.() ?? [];
      if (rootRef.current && path.includes(rootRef.current)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const pick = (v: T) => {
    setOpen(false);
    if (v !== value) onChange(v);
    triggerRef.current?.focus();
  };

  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + delta + options.length) % options.length);
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && open) {
      e.preventDefault();
      setActive(options.length - 1);
    } else if ((e.key === 'Enter' || e.key === ' ') && open) {
      e.preventDefault();
      const opt = options[active];
      if (opt) pick(opt.value);
    }
  };

  // Group options while preserving declaration order.
  const sections: { label?: string; items: { opt: SelectOption<T>; index: number }[] }[] = [];
  options.forEach((opt, index) => {
    const last = sections[sections.length - 1];
    if (!last || last.label !== opt.group) sections.push({ label: opt.group, items: [{ opt, index }] });
    else last.items.push({ opt, index });
  });

  return (
    <div ref={rootRef} class="gf-select" data-open={open || undefined} data-compact={compact || undefined}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        class="gf-select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onTriggerKey}
      >
        {current?.icon && <span class="gf-select-icon" aria-hidden="true">{current.icon}</span>}
        <span class="gf-select-label" data-placeholder={!current || undefined}>
          {current ? current.label : placeholder}
        </span>
        <svg class="gf-select-chevron" width="10" height="6" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          ref={menuRef}
          id={listId}
          role="listbox"
          class="gf-select-menu"
          data-dir={dir}
          data-align={align}
        >
          {sections.map((sec) => (
            <div class="gf-select-group" role={sec.label ? 'group' : undefined} aria-label={sec.label}>
              {sec.label && <div class="gf-select-group-label">{sec.label}</div>}
              {sec.items.map(({ opt, index }) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    class="gf-select-opt"
                    data-active={index === active || undefined}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(opt.value)}
                  >
                    {opt.icon && <span class="gf-select-icon" aria-hidden="true">{opt.icon}</span>}
                    <span class="gf-select-opt-text">
                      <span class="gf-select-opt-row">
                        <span class="gf-select-opt-label">{opt.label}</span>
                        {opt.badge && <span class="gf-select-badge">{opt.badge}</span>}
                      </span>
                      {opt.hint && <span class="gf-select-opt-hint">{opt.hint}</span>}
                    </span>
                    <svg class="gf-select-check" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                      {selected && (
                        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                      )}
                    </svg>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
