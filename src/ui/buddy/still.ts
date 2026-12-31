/*
  The buddy as static markup: the frame the engine paints when it holds still,
  written out as SVG. The website puts one in its HTML wherever a buddy goes, so
  the page shows the real buddy before .output/site/buddy.js swaps in the live one (and
  without scripts). `pnpm site:buddies` rewrites them; tests/site-buddies.test.ts
  fails when they drift from the engine.
*/

import { MOODS } from './clips';
import { BuddyMotion, HALO, type Mood, PAPER, printAttr, scene, SQUARE, toAttrs, Z_PATH } from './character';
import { MAGNIFIER, THOUGHT_DOODLES } from './face';
import { n4 } from './format';
import { lineScale } from './scene';
import type { PoseName } from './origami';

// Inline, so the buddy looks the same wherever it is drawn: Buddy.tsx uses these too.
const INK = 'var(--gf-sticky-ink)';
export const EYE = `fill:${INK};stroke:${INK};stroke-width:0.3;stroke-linejoin:round`;
export const GLINT = 'fill:#fff;stroke:none';
/** Its outline only rounds the mouth's corners: the line's weight is in its shape (`mouthPath`). */
export const MOUTH_WIDTH = 0.5;
export const MOUTH = `fill:${INK};stroke:${INK};stroke-width:${MOUTH_WIDTH};stroke-linecap:round;stroke-linejoin:round`;
/** A panel's outline in its own colour, which keeps a hairline of page from showing between neighbours. */
export const leafStroke = (size: number) => n4(HALO.width * lineScale(size));
/** A creased edge drawn over it: thin and solid, so it stays crisp and even instead of blotching where edges meet. */
export const SEAM_STROKE = '0.1';
/** Clear glass: nothing over the eye behind it but the light on its rim, so the ink stays ink. */
export const MAGNIFIER_LENS = `fill:none;stroke:${INK};stroke-width:${MAGNIFIER.lens.width}`;
export const MAGNIFIER_HANDLE = `fill:none;stroke:${INK};stroke-width:${MAGNIFIER.handleWidth};stroke-linecap:round`;
export const MAGNIFIER_SHINE = `fill:none;stroke:#fff;stroke-width:0.45;stroke-linecap:round;opacity:0.9`;
/** An idea's cut-out: its paper, outlined in ink. */
export const ideaDoodleStyle = (color: string) =>
  `fill:${color};stroke:${INK};stroke-width:${THOUGHT_DOODLES.strokeWidth};stroke-linecap:round;stroke-linejoin:round`;
export const LEAF = `fill:${PAPER};stroke:${HALO.stroke}`;
export const sheet = (k: number, pad: 'a' | 'b', size: number) => `fill:color-mix(in srgb, var(--gf-sticky-pad-${pad}, ${PAPER}) ${k}%, #000);stroke:rgb(0 0 0 / 0.1);stroke-width:${n4(0.35 * lineScale(size))};stroke-linejoin:round`;

/** Attributes in a fixed order, leaving out empty ones. */
const attrs = (a: Record<string, string | undefined>) =>
  Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('');

/** Opacity worth writing: undefined when fully opaque. */
const fade = (v: string | undefined) => (v === undefined || Number(v) >= 1 ? undefined : v);
const shown = (v: string | undefined) => v === undefined || Number(v) > 0.01;

/**
 * The still buddy for `mood`, as an `<svg>` element. `id` prefixes the ids its
 * clip paths need, so it must be unique on the page. Extra attributes (such as
 * `data-demo-buddy`) go on the root, after the mood. `size` is the pixels it will
 * be shown at, which decides what is worth drawing (the magnifier, shadows); a page
 * that sizes it with CSS gets the 88 pixel buddy.
 */
export function stillBuddy(mood: Mood, id: string, extra = '', pose: PoseName | null = null, size = 88): string {
  const m = new BuddyMotion({ mood, reduced: true });
  m.hold(pose);
  const s = scene(m.step(0), size);
  const f = toAttrs(s);
  const out: string[] = [];
  const face: string[] = [];
  const defs: string[] = [];
  const tag = (name: string, a: Record<string, string | undefined>) => `<${name}${attrs(a)}/>`;

  const eyes = ['L', 'R'].flatMap((s) => [
    tag('path', { d: f[`eye${s}:d`], transform: f[`eye${s}:transform`], style: EYE }),
    shown(f[`glint${s}:opacity`]) ? tag('circle', { r: f[`glint${s}:r`], transform: f[`glint${s}:transform`], style: GLINT, opacity: fade(f[`glint${s}:opacity`]) }) : '',
  ]);
  face.push(`<g transform="${f['eyes:transform']}">${eyes.join('')}</g>`);
  face.push(tag('path', { d: f['mouth:d'], transform: f['mouth:transform'], style: MOUTH }));
  defs.push(`<g id="${id}-face"><g transform="${f['look:transform']}">${face.join('')}</g></g>`);

  // Props rendered outside the face group so they're not clipped by paper folds
  const props: string[] = [];
  if (shown(f['magnifier:opacity'])) {
    const lens = tag('circle', { cx: String(MAGNIFIER.lens.x), cy: String(MAGNIFIER.lens.y), r: String(MAGNIFIER.lens.r), style: MAGNIFIER_LENS });
    const handle = tag('path', { d: MAGNIFIER.handle, style: MAGNIFIER_HANDLE });
    const shine = tag('path', { d: MAGNIFIER.shine, style: MAGNIFIER_SHINE });
    props.push(`<g transform="${f['magnifier:transform']}" opacity="${fade(f['magnifier:opacity']) ?? 1}">${lens}${handle}${shine}</g>`);
  }
  if (shown(f['ideas:opacity'])) {
    const doodles = THOUGHT_DOODLES.doodles.map((doodle, i) => `<g transform="${f[`idea${i}:transform`]}">${tag('path', { d: doodle.d, style: ideaDoodleStyle(doodle.color) })}</g>`).join('');
    props.push(`<g opacity="${fade(f['ideas:opacity']) ?? 1}">${doodles}</g>`);
  }

  for (const i of [1, 0]) {
    const o = f[`sheet${i}:opacity`];
    if (shown(o)) out.push(tag('path', { d: SQUARE, transform: f[`sheet${i}:transform`], style: sheet(i ? 86 : 93, i ? 'b' : 'a', size), opacity: fade(o) }));
  }
  const { silhouette, slots, rim } = s.paper;
  if (silhouette) out.push(tag('path', { d: silhouette.d, fill: 'none', stroke: HALO.stroke, 'stroke-width': n4(silhouette.width), opacity: n4(silhouette.opacity), 'stroke-linejoin': 'round' }));
  for (const [i, slot] of slots.entries()) {
    out.push(tag('path', { d: slot.d, style: slot.style, 'stroke-width': leafStroke(size), 'stroke-linejoin': 'round' }));
    if (slot.cuts.d) out.push(tag('path', { d: slot.cuts.d, style: slot.cuts.style, 'stroke-width': n4(slot.cuts.width), 'stroke-linejoin': 'round' }));
    if (slot.forming.d) out.push(tag('path', { d: slot.forming.d, style: slot.forming.style }));
    if (slot.seams.d) out.push(tag('path', { d: slot.seams.d, style: slot.seams.style, 'stroke-width': n4(slot.seams.width), 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    if (!slot.print) continue;
    defs.push(`<clipPath id="${id}-c${i}">${tag('path', { d: slot.print.clip })}</clipPath>`);
    out.push(tag('use', { href: `#${id}-face`, transform: printAttr(slot.print.m), 'clip-path': `url(#${id}-c${i})`, opacity: fade(n4(slot.print.opacity)) }));
  }
  // A cut sheet that still lies flat wears the note's outline as one line (a still buddy is folded, so this is rare).
  if (rim) out.push(tag('path', { d: rim.d, style: `fill:none;stroke:${HALO.stroke}`, 'stroke-width': leafStroke(size), 'stroke-linejoin': 'round', opacity: fade(n4(rim.opacity)) }));
  // Props are added after the paper slots so they're not clipped
  out.push(...props);
  for (const z of ['z1', 'z2']) {
    const o = f[`${z}:opacity`];
    if (shown(o)) out.push(tag('path', { class: 'zz', d: Z_PATH, transform: f[`${z}:transform`], opacity: fade(o) }));
  }

  const rest = extra ? ` ${extra.trim()}` : '';
  return (
    `<svg class="gf-buddy" data-mood="${mood}"${rest} viewBox="0 0 24 24" aria-hidden="true">` +
    `<defs>${defs.join('')}</defs>` +
    `<g transform="${f['rig:transform']}">${out.join('')}</g>` +
    `</svg>`
  );
}



/**
 * A page with every `<svg class="gf-buddy">` redrawn as the still buddy for its
 * `data-mood` (clear if it has none), keeping `data-demo-buddy`. Ids run gfb-1,
 * gfb-2... in page order.
 */
export function redrawStillBuddies(html: string): string {
  let n = 0;
  return html.replace(/<svg class="gf-buddy"[^>]*>[\s\S]*?<\/svg>/g, (svg) => {
    const open = svg.slice(0, svg.indexOf('>'));
    const m = /data-mood="([a-z]+)"/.exec(open)?.[1] as Mood | undefined;
    const mood = m && MOODS.includes(m) ? m : 'clear';
    const width = Number(/\swidth="(\d+(?:\.\d+)?)"/.exec(open)?.[1]) || undefined;
    return stillBuddy(mood, `gfb-${++n}`, /\sdata-demo-buddy\b/.test(open) ? 'data-demo-buddy' : '', null, width);
  });
}
