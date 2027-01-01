/*
  The home page's giant face. The page is its paper, so only the face is drawn: the engine's own eyes and
  mouth, in its own springs and clips, with no note around them. Its mood is a score instead of a state: it
  starts uneasy and eases towards content as the mistakes go, then grins when there are none.
*/

import { render } from 'preact';
import { BuddyMotion, type Pose } from '../ui/buddy/character';
import { LOOKS, type Look } from '../ui/buddy/clips';
import { clamp, lerp } from '../ui/buddy/motion';
import { mount } from '../ui/buddy/runner';
import { EYE, GLINT, MOUTH } from '../ui/buddy/still';

const UNEASY = LOOKS.surprised;
const EASED = LOOKS.clear;
const KEYS = Object.keys(UNEASY) as (keyof Look)[];

class FaceMotion extends BuddyMotion {
  /** How many of the mistakes are gone, 0 to 1, and how far the face has followed. */
  score = 0;
  private eased = 0;

  /** It has no paper to fold, so it never performs a fold or idles. */
  override setCalm() {
    super.setCalm(true);
  }

  override step(dt: number): Pose {
    const p = super.step(dt);
    // The first step runs inside the engine's constructor, before the fields above exist.
    if (this.eased === undefined || this.mood !== 'surprised') return p;
    this.eased = this.reduced ? this.score : lerp(this.eased, this.score, 1 - Math.exp(-5 * dt));
    // Where a clip has it smiling, the smile wins.
    const share = this.eased * (1 - clamp(p.cl, 0, 1));
    const out = p as unknown as Record<string, number>;
    for (const k of KEYS) if (k !== 'by') out[k]! += (EASED[k] - UNEASY[k]) * share;
    return p;
  }
}

/** Which way a point pulls the eyes. The face is as wide as the page, so it looks further than the small one does. */
const pull = (d: number) => Math.sign(d) * Math.min(1, Math.abs(d)) ** 0.5;

/** Brings the face in `host` to life. site/proof.js tells it the score, where to look and whether the page is paused. */
export function pageFace(host: HTMLElement, wake: () => void) {
  const motion = new FaceMotion({ mood: 'surprised', reduced: true, calm: true });
  const box = host.querySelector('[data-face]')!;
  box.replaceChildren();
  render(
    <svg class="face" viewBox="6.5 7.6 11 9.9" aria-hidden="true">
      <g data-part="rig">
        <g data-part="look">
          <g data-part="eyes">
            <path data-part="eyeL" style={EYE} />
            <circle data-part="glintL" style={GLINT} />
            <path data-part="eyeR" style={EYE} />
            <circle data-part="glintR" style={GLINT} />
          </g>
          <path data-part="mouth" style={MOUTH} />
        </g>
      </g>
    </svg>,
    box,
  );
  const svg = box.querySelector('svg')!;
  mount(svg, motion, { look: false, still: false, setTotal() {}, setWidth() {} });

  let pointer: { x: number; y: number } | null = null;
  let left = 0;
  const look = () => {
    const [x, y] = (host.dataset.look ?? '').split(' ').map(Number);
    const at = y === undefined ? pointer : { x: x!, y };
    const r = svg.getBoundingClientRect();
    motion.look(at && { x: pull((at.x - r.left - r.width / 2) / innerWidth) * 1.2, y: pull((at.y - r.top - r.height / 2) / innerHeight) * 1.2 });
  };
  const read = () => {
    const [now, total] = (host.dataset.score ?? '1 1').split(' ').map(Number) as [number, number];
    motion.score = (total - now) / total;
    motion.setMood(host.hasAttribute('data-asleep') ? 'asleep' : now ? 'surprised' : 'done');
    wake();
    // One fewer: it smiles for a moment before it settles, a little easier than it was.
    if (now && now < left) motion.tick();
    left = now;
    motion.dirty = true;
    look();
  };
  new MutationObserver(read).observe(host, { attributes: true, attributeFilter: ['data-score', 'data-look', 'data-asleep'] });
  host.closest('section')?.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointer = { x: e.clientX, y: e.clientY };
    wake();
    look();
  }, { passive: true });
  read();
}
