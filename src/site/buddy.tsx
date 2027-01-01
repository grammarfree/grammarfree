/*
  The website's buddies. Every `svg.gf-buddy` in the page's markup is a static
  picture (kept as the no-script fallback); this swaps each for the live buddy
  from src/ui, so the site and the extension share one animation system.
  Built to .output/site/buddy.js by `pnpm build:site`.
*/

import { render } from 'preact';
import { Buddy, type Mood } from '../ui/Buddy';
import type { PoseName } from '../ui/buddy/character';
import { setLiveliness } from '../ui/buddy/runner';

import { MOODS } from '../ui/buddy/clips';
const moodOf = (svg: Element): Mood => {
  const m = svg.getAttribute('data-mood');
  return MOODS.includes(m as Mood) ? (m as Mood) : 'clear';
};

const hero = document.querySelector('.paper-hero');
let rest: number;
function wakeHero() {
  setLiveliness('calm');
  clearTimeout(rest);
  rest = window.setTimeout(() => setLiveliness('still'), 3200);
}
if (hero) {
  setLiveliness('still');
  hero.addEventListener('pointermove', wakeHero, { passive: true });
  hero.addEventListener('input', wakeHero);
}

function upgrade(svg: SVGSVGElement) {
  const host = document.createElement('span');
  host.style.display = 'contents';
  svg.replaceWith(host);

  const demo = svg.hasAttribute('data-demo-buddy');
  const art = host.closest('.paper-art');
  // A buddy in one of the docs' clips holds still while its clip is paused.
  const clip = host.closest('[data-clip]');
  const size = art ? 520 : 24;
  const draw = (mood: Mood) => render(<Buddy mood={mood} react={!art} size={size} still={!!clip?.hasAttribute('data-paused')} />, host);
  draw(moodOf(svg));

  // The home page's example and the clips change its mood by setting data-mood on it.
  const live = host.firstElementChild;
  if (!demo || !live) return;
  live.setAttribute('data-demo-buddy', '');
  const redraw = (changes: MutationRecord[]) => {
    if (art && changes.some((change) => change.oldValue !== live.getAttribute('data-mood'))) wakeHero();
    draw(moodOf(live));
  };
  new MutationObserver(redraw).observe(live, { attributes: true, attributeOldValue: !!art, attributeFilter: ['data-mood'] });
  if (clip) new MutationObserver(redraw).observe(clip, { attributes: true, attributeFilter: ['data-paused'] });
}

for (const svg of document.querySelectorAll<SVGSVGElement>('svg.gf-buddy')) {
  const stage = svg.closest<HTMLElement>('[data-paper-pose]');
  if (!stage) {
    upgrade(svg);
    continue;
  }
  const pose = stage.dataset.paperPose as PoseName;
  const example = stage.closest('.paper-folds')?.querySelector<HTMLElement>(`[data-fold="${pose}"]`);
  const button = example?.querySelector<HTMLButtonElement>('[data-play-fold]');
  const result = example?.querySelector('[data-after]');
  const label = result?.querySelector('[data-example-label]');
  const mood = moodOf(svg);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  const draw = (scrub: number) => render(<Buddy mood={mood} size={600} pose={pose} scrub={scrub} look={false} still />, stage);
  const finish = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    draw(1);
  };
  finish();
  if (button) button.hidden = false;
  result?.setAttribute('aria-live', 'polite');
  motion.addEventListener('change', finish);
  new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting || !frame) return;
    const box = stage.getBoundingClientRect();
    if (!box.height || box.bottom <= 0 || box.top >= window.innerHeight) finish();
  }).observe(stage);
  button?.addEventListener('click', () => {
    example?.setAttribute('data-applied', '');
    if (label) label.textContent = pose === 'crane' ? 'Rewrite applied' : pose === 'fan' ? 'All clear' : 'Checking paused';
    button.textContent = motion.matches ? 'Example applied' : 'Replay fold';
    if (motion.matches) {
      finish();
      return;
    }
    cancelAnimationFrame(frame);
    const box = stage.getBoundingClientRect();
    if (box.bottom > window.innerHeight || box.top < 0) stage.scrollIntoView({ block: 'nearest' });
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - start) / 1500, 1);
      draw(progress);
      frame = progress < 1 ? requestAnimationFrame(step) : 0;
    };
    draw(0);
    frame = requestAnimationFrame(step);
  });
}
