/*
  Drives every buddy on the page from one animation loop. It pauses while the tab is
  hidden, skips a buddy that is scrolled out of view, stops entirely when nothing is
  moving (reduced motion, or the user asked for stillness), and caps the rate at
  about 60fps on faster screens.
*/

import type { BuddyPrefs } from '../../core/types';
import { applyPaper } from './palette';
import { BuddyMotion, scene, toAttrs, type Liveliness, type Scene } from './character';

interface Job {
  /** How many paper slots are mounted. */
  slots: number;
  setTotal: (n: number) => void;
  svg: SVGSVGElement;
  size: number;
  motion: BuddyMotion;
  look: boolean;
  visible: boolean;
  rect: DOMRect | null;
  rectAt: number;
  parts: Map<string, Element>;
  last: Record<string, string>;
  still: boolean;
  /** A point in the viewport it should watch instead of the pointer, such as the caret. */
  target: { x: number; y: number } | null;
  targetAt: number;
}

const jobs = new Set<Job>();
let raf = 0;
let prev = 0;
const pointer = { x: 0, y: 0, at: -Infinity };
let level: Liveliness = 'lively';
const media = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)');

function settle(job: Job) {
  job.motion.setReduced(job.still || level === 'still' || !!media?.matches);
  job.motion.setCalm(level === 'calm');
}

/** How much every buddy moves on its own, from the user's settings. */
export function setLiveliness(next: Liveliness) {
  if (next === level) return;
  level = next;
  for (const job of jobs) settle(job);
  kick();
}

media?.addEventListener('change', () => {
  for (const job of jobs) settle(job);
  kick();
});

let listening = false;
const onPointer = (e: PointerEvent) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.at = performance.now();
};

/** Collect `data-part` elements once; a frame key is `part:attribute`. */
function collect(svg: SVGSVGElement) {
  const parts = new Map<string, Element>();
  for (const el of svg.querySelectorAll('[data-part]')) parts.set(el.getAttribute('data-part')!, el);
  return parts;
}

const paint = (job: Job) => write(job, scene(job.motion.step(0), job.size));

function write(job: Job, s: Scene) {
  // One slot per panel: they change with the model the paper is cut as (or a lab draft of it).
  if (s.paper.slots.length !== job.slots) {
    job.slots = s.paper.slots.length;
    job.setTotal(job.slots);
  }
  const frame = toAttrs(s);
  for (const key in frame) {
    const value = frame[key]!;
    if (job.last[key] === value) continue;
    job.last[key] = value;
    const at = key.indexOf(':');
    const el = job.parts.get(key.slice(0, at));
    el?.setAttribute(key.slice(at + 1), value);
  }
}

/** How far and which way the pointer pulls the eyes: 0 at the buddy, easing out to 1 well away from it. */
const pull = (d: number) => Math.sign(d) * Math.min(1, Math.abs(d)) ** 0.65;

function tick(job: Job, dt: number, now: number) {
  const m = job.motion;
  if (m.reduced) {
    if (m.dirty) {
      m.dirty = false;
      paint(job);
    }
    return;
  }
  if (!job.visible) return;
  if (job.look) {
    // The caret wins while the user is typing; then the pointer, while it is moving.
    const at = job.target && now - job.targetAt < 2500 ? job.target : now - pointer.at < 4000 ? pointer : null;
    if (!at) m.look(null);
    else {
      if (!job.rect || now - job.rectAt > 200) {
        job.rect = job.svg.getBoundingClientRect();
        job.rectAt = now;
      }
      const r = job.rect;
      const range = 140 + r.width * 2;
      m.look({ x: pull((at.x - r.left - r.width / 2) / range), y: pull((at.y - r.top - r.height / 2) / range) });
    }
  }
  m.dirty = false;
  write(job, scene(m.step(dt), job.size));
}

function frame(now: number) {
  raf = 0;
  if (document.hidden || !jobs.size) return;
  const dt = prev ? (now - prev) / 1000 : 1 / 60;
  if (dt < 0.0155) {
    raf = requestAnimationFrame(frame);
    return;
  }
  prev = now;
  let busy = false;
  for (const job of jobs) {
    tick(job, dt, now);
    busy ||= job.visible && !job.motion.reduced;
  }
  if (busy) raf = requestAnimationFrame(frame);
  else prev = 0;
}

/** Wake the loop after something changed, such as a new mood on a buddy that was holding still. */
export function kick() {
  if (!raf && jobs.size && !document.hidden) raf = requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => (document.hidden ? (prev = 0) : kick()));

export interface MountOptions {
  setTotal(n: number): void;
  setWidth(n: number): void;
  /** Let the eyes follow the pointer. */
  look: boolean;
  /** Never animate, whatever the system preference. */
  still: boolean;
}

export interface Mounted {
  /** Find the parts again and redraw them all, recounting the paper's slots (its model may have been redefined). */
  refresh(): void;
  /** Watch a point in the viewport for a moment (the caret as it moves), or stop. */
  watch(at: { x: number; y: number } | null): void;
  stop(): void;
}

/** Start driving `svg` with `motion`. */
export function mount(svg: SVGSVGElement, motion: BuddyMotion, { look, still, setTotal, setWidth }: MountOptions): Mounted {
  const job: Job = { slots: 0, setTotal, svg, size: svg.getBoundingClientRect().width || svg.width.baseVal.value, motion, look, visible: true, rect: null, rectAt: 0, parts: collect(svg), last: {}, still, target: null, targetAt: 0 };
  const resize = new ResizeObserver(([entry]) => {
    const width = entry!.contentRect.width;
    if (width > 0 && job.size !== width) { job.size = width; setWidth(width); }
  });
  resize.observe(svg);
  setWidth(job.size);
  jobs.add(job);
  settle(job);
  if (look && !listening) {
    listening = true;
    addEventListener('pointermove', onPointer, { passive: true, capture: true });
  }

  // First frame is drawn now, before the browser paints.
  paint(job);

  const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
    job.visible = entries[entries.length - 1]!.isIntersecting;
    if (job.visible) { job.rect = null; kick(); }
  });
  seen?.observe(svg);

  kick();
  return {
    refresh() {
      job.parts = collect(svg);
      job.last = {};
      paint(job);
    },
    watch(at) {
      job.target = at;
      job.targetAt = performance.now();
      kick();
    },
    stop() {
      resize.disconnect();
      jobs.delete(job);
      seen?.disconnect();
      if (listening && ![...jobs].some((j) => j.look)) {
        listening = false;
        removeEventListener('pointermove', onPointer, { capture: true });
      }
    },
  };
}

/** Whether a new buddy should start out holding still. */
export const prefersStill = () => level === 'still' || !!media?.matches;
export const prefersCalm = () => level === 'calm';

/** Dress every buddy under `el` as the user chose, and set how much they all move. */
export function applyBuddyPrefs(el: HTMLElement, prefs: BuddyPrefs) {
  applyPaper(el, prefs.color);
  setLiveliness(prefs.motion);
}
