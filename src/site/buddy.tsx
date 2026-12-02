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
  const draw = (mood: Mood) => render(<Buddy mood={mood} react size={24} />, host);
  draw(moodOf(svg));

  // The home page's example changes its buddy's mood by setting data-mood on it.
  const live = host.firstElementChild;
  if (!demo || !live) return;
  live.setAttribute('data-demo-buddy', '');
  new MutationObserver(() => draw(moodOf(live))).observe(live, { attributes: true, attributeFilter: ['data-mood'] });
}

for (const svg of document.querySelectorAll<SVGSVGElement>('svg.gf-buddy')) upgrade(svg);
