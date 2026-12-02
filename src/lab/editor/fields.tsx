/* Small form pieces the lab's editor shares: a number box, a slider with its number, a checkbox and a draggable square. */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { V2 } from '../../ui/buddy/origami';
import { clamp01 } from './draft';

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
