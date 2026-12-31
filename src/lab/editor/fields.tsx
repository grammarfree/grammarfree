/* Small form pieces the lab's editor shares: a number box, a slider with its number, a checkbox and a draggable square. */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { V2 } from '../../ui/buddy/origami';
import { clamp01, roundTo } from './draft';

export function Num({ value, onChange, step = 0.01, min, max, label, class: cls }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; label: string; class?: string }) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);
  return (
    <input
      class={`ed-num ${cls ?? ''}`}
      type="number"
      inputMode="decimal"
      aria-label={label}
      title={label}
      value={text}
      step={step}
      min={min}
      max={max}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setText(String(value));
      }}
      onInput={(e) => {
        const t = (e.currentTarget as HTMLInputElement).value;
        setText(t);
        const n = Number(t);
        if (t.trim() !== '' && Number.isFinite(n)) onChange(min !== undefined && max !== undefined ? Math.min(max, Math.max(min, n)) : n);
      }}
    />
  );
}

export function Slider({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  return (
    <div class="ed-slider">
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onInput={(e) => onChange(Number((e.currentTarget as HTMLInputElement).value))} />
      <Num label={label} value={value} onChange={onChange} step={step} min={min} max={max} />
    </div>
  );
}

export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label class="ed-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Row({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="ed-row">
      <span class="lab-label">{label}</span>
      <div class="ed-row-body">{children}</div>
    </div>
  );
}

/** The way each arrow key points on the page, y down. */
export const ARROWS: Record<string, V2> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Where an arrow key moves a point of the square to (a hundredth, or a twentieth with Shift), or null for any other key. */
export function arrowStep(e: KeyboardEvent, [x, y]: V2): V2 | null {
  const by = ARROWS[e.key];
  if (!by) return null;
  e.preventDefault();
  const d = e.shiftKey ? 0.05 : 0.01;
  return [roundTo(clamp01(x + by[0] * d)), roundTo(clamp01(y + by[1] * d))];
}

/** Keeps the keyboard on a list row that a button just moved, added or deleted: rows carry `data-row`, their buttons `data-tool`. */
export function useRowFocus() {
  const list = useRef<HTMLOListElement>(null);
  const want = useRef<[row: number, tool: string] | null>(null);
  useEffect(() => {
    if (!want.current || !list.current) return;
    const [row, tool] = want.current;
    want.current = null;
    const at = (t: string) => list.current!.querySelector<HTMLButtonElement>(`[data-row="${Math.max(0, row)}"] [data-tool="${t}"]:not(:disabled)`);
    (at(tool) ?? at('item'))?.focus();
  });
  return { list, focusRow: (row: number, tool: string) => (want.current = [row, tool]) };
}

/** Pointer position in the 0..1 square of an svg whose viewBox is `view` (x, y, size). */
export function toSquare(svg: SVGSVGElement, e: { clientX: number; clientY: number }, view: readonly [number, number, number]): V2 {
  const r = svg.getBoundingClientRect();
  return [clamp01(view[0] + ((e.clientX - r.left) / r.width) * view[2]), clamp01(view[1] + ((e.clientY - r.top) / r.height) * view[2])];
}

/**
 * Props for something draggable inside the svg: it reports the pointer in the square while held.
 * `start` fires on press (to take an undo point) and `click` instead of moves when nothing was dragged.
 */
export function dragger(svg: () => SVGSVGElement | null, view: readonly [number, number, number], on: { start?: () => void; move: (p: V2, e: PointerEvent) => void; click?: () => void }) {
  return {
    onPointerDown(e: PointerEvent) {
      const el = e.currentTarget as SVGElement;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      on.start?.();
      const from = [e.clientX, e.clientY];
      let moved = false;
      const move = (ev: PointerEvent) => {
        if (!moved && Math.hypot(ev.clientX - from[0]!, ev.clientY - from[1]!) < 4) return;
        moved = true;
        const s = svg();
        if (s) on.move(toSquare(s, ev, view), ev);
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        if (!moved) on.click?.();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    },
  };
}
