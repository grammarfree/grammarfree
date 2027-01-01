/*
  The website's buddies. Every `svg.gf-buddy` in the page's markup is a static
  picture (kept as the no-script fallback); this swaps each for the live buddy
  from src/ui, so the site and the extension share one animation system.
  Built to .output/site/buddy.js by `pnpm build:site`.
*/

import { render } from 'preact';
import { Buddy, type Mood } from '../ui/Buddy';
import type { PoseName } from '../ui/buddy/character';
import { MOODS } from '../ui/buddy/clips';
import { kick, setLiveliness } from '../ui/buddy/runner';
import { pageFace } from './face';

const moodOf = (svg: Element): Mood => {
  const m = svg.getAttribute('data-mood');
  return MOODS.includes(m as Mood) ? (m as Mood) : 'clear';
};
const motion = matchMedia('(prefers-reduced-motion: reduce)');

// On the site's own pages (not the lab) a buddy moves when something happens, then holds still, so nothing runs for nobody.
const onPaper = document.body.matches('[class*="paper-"]');
let rest = 0;
let restAt = 0;
function wake(ms = 3200) {
  if (!onPaper) return;
  setLiveliness('calm');
  kick();
  restAt = Math.max(restAt, performance.now() + ms);
  clearTimeout(rest);
  rest = window.setTimeout(() => setLiveliness('still'), restAt - performance.now());
}
wake();

function upgrade(svg: SVGSVGElement) {
  const host = document.createElement('span');
  host.style.display = 'contents';
  svg.replaceWith(host);

  const demo = svg.hasAttribute('data-demo-buddy');
  // A buddy in one of the docs' clips holds still while its clip is paused.
  const clip = host.closest('[data-clip]');
  const draw = (mood: Mood, count = 0) => render(<Buddy mood={mood} count={count} react size={24} still={!!clip?.hasAttribute('data-paused')} />, host);
  draw(moodOf(svg), Number(svg.getAttribute('data-count')) || 0);

  // The home page, /start and the clips change its mood by setting data-mood on it, and what it is
  // counting with data-count: one fewer is a tick of its pencil, as in the extension.
  const live = host.firstElementChild;
  if (!demo || !live) return;
  live.setAttribute('data-demo-buddy', '');
  const redraw = () => {
    // Long enough for the longest thing it does, which is the crane, unless it is the corner note while that is away.
    wake(live.closest('.corner:not([data-here])') ? undefined : 8000);
    draw(moodOf(live), Number(live.getAttribute('data-count')) || 0);
  };
  new MutationObserver(redraw).observe(live, { attributes: true, attributeFilter: ['data-mood', 'data-count'] });
  live.addEventListener('pointerenter', () => wake());
  if (clip) new MutationObserver(redraw).observe(clip, { attributes: true, attributeFilter: ['data-paused'] });
}

/**
 * A sheet of paper the visitor can fold: dragged along its fold, or played by the page with a `gf:fold` event.
 * When a drag ends it finishes the nearer way and says so with `gf:folded`.
 */
function foldable(stage: HTMLElement) {
  const pose = stage.dataset.paperPose as PoseName;
  // The crane folds as it is pulled to the right, and the blanket as it is pulled up.
  const up = pose === 'tucked';
  let at = up ? 0 : 1;
  let frame = 0;
  const draw = (to: number) => {
    at = to;
    const mood = up && at > 0.5 ? 'asleep' : 'clear';
    render(<Buddy mood={mood} size={600} pose={pose} scrub={at} look={false} still />, stage);
  };
  const play = (to: number, from = at, done?: () => void) => {
    cancelAnimationFrame(frame);
    const ms = (up ? 600 : 1900) * Math.abs(to - from);
    if (motion.matches || ms < 1) {
      draw(to);
      done?.();
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      draw(from + (to - from) * t);
      if (t < 1) frame = requestAnimationFrame(step);
      else done?.();
    };
    draw(from);
    frame = requestAnimationFrame(step);
  };
  stage.replaceChildren();
  draw(at);
  stage.addEventListener('gf:fold', (e) => {
    const { from, to } = (e as CustomEvent<{ from?: number; to: number }>).detail;
    play(to, from);
  });
  // Out of sight it finishes at once.
  new IntersectionObserver(([entry]) => {
    if (!entry!.isIntersecting && frame && at > 0 && at < 1) {
      cancelAnimationFrame(frame);
      draw(Math.round(at));
    }
  }).observe(stage);

  stage.setAttribute('data-foldable', '');
  let grip: { start: number; from: number } | null = null;
  const where = (e: PointerEvent) => (up ? -e.clientY * 3 : e.clientX);
  stage.addEventListener('pointerdown', (e) => {
    // A finger moving up or down is scrolling the page; the button beside it pulls the blanket.
    if (e.button || (up && e.pointerType === 'touch')) return;
    cancelAnimationFrame(frame);
    grip = { start: where(e), from: at };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (grip) draw(Math.min(1, Math.max(0, grip.from + (where(e) - grip.start) / (stage.clientWidth * 0.8))));
  });
  const drop = () => {
    if (!grip) return;
    grip = null;
    const to = Math.round(at);
    play(to, at, () => stage.dispatchEvent(new CustomEvent('gf:folded', { detail: { at: to } })));
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);
}

const stages = [...document.querySelectorAll<HTMLElement>('[data-paper-pose]')];
for (const svg of document.querySelectorAll<SVGSVGElement>('svg.gf-buddy')) if (!svg.closest('[data-paper-pose]')) upgrade(svg);
for (const stage of stages) foldable(stage);

const face = document.querySelector<HTMLElement>('[data-page-face]');
if (face) pageFace(face, wake);

// Nothing left to fix: the worried note gathers itself, pleats and flicks open, and the fan stays open.
// `detail.wait` is how long the note is on its way into sight.
document.addEventListener('gf:fan', (e) => {
  const stage = e.target as HTMLElement;
  const draw = (mood: Mood, pose: PoseName | null, still = false) => render(<Buddy mood={mood} pose={pose} size={600} look={false} still={still} />, stage);
  stage.replaceChildren();
  if (motion.matches) return draw('clear', 'fan', true);
  const wait = (e as CustomEvent<{ wait: number } | null>).detail?.wait ?? 450;
  wake(wait + 6600);
  draw('surprised', null);
  setTimeout(() => stage.isConnected && draw('clear', 'fan'), wait);
});
