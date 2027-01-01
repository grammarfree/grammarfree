/*
  The website's buddies. Every `svg.gf-buddy` in the page's markup is a static
  picture (kept as the no-script fallback); this swaps each for the live buddy
  from src/ui, so the site and the extension share one animation system.
  Built to .output/site/buddy.js by `pnpm build:site`.
*/

import { render } from 'preact';
import { Buddy, type Mood } from '../ui/Buddy';

import { MOODS } from '../ui/buddy/clips';
const moodOf = (svg: Element): Mood => {
  const m = svg.getAttribute('data-mood');
  return MOODS.includes(m as Mood) ? (m as Mood) : 'clear';
};

function upgrade(svg: SVGSVGElement) {
  const host = document.createElement('span');
  host.style.display = 'contents';
  svg.replaceWith(host);

  const demo = svg.hasAttribute('data-demo-buddy');
  // A buddy in one of the docs' clips holds still while its clip is paused.
  const clip = host.closest('[data-clip]');
  const draw = (mood: Mood, count = 0) => render(<Buddy mood={mood} count={count} react size={24} still={!!clip?.hasAttribute('data-paused')} />, host);
  draw(moodOf(svg));

  // The home page, /start and the clips change its mood by setting data-mood on it, and what it is
  // counting with data-count: one fewer is a tick of its pencil, as in the extension.
  const live = host.firstElementChild;
  if (!demo || !live) return;
  live.setAttribute('data-demo-buddy', '');
  const redraw = () => draw(moodOf(live), Number(live.getAttribute('data-count')) || 0);
  new MutationObserver(redraw).observe(live, { attributes: true, attributeFilter: ['data-mood', 'data-count'] });
  if (clip) new MutationObserver(redraw).observe(clip, { attributes: true, attributeFilter: ['data-paused'] });
}

for (const svg of document.querySelectorAll<SVGSVGElement>('svg.gf-buddy')) upgrade(svg);
