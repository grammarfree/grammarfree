/*
  The home page's giant face, and the 404's. The page is its paper, so only the face is drawn: the engine's own
  eyes and mouth, in its own springs and clips, with no note around them. On the home page its mood is a score
  instead of a state: uneasy at first, a little easier with every mistake that goes, and happiest at none.
*/

import { render } from 'preact';
import { BuddyMotion, type Pose } from '../ui/buddy/character';
import { LOOKS, type Look } from '../ui/buddy/clips';
import { clamp, lerp } from '../ui/buddy/motion';
import { mount } from '../ui/buddy/runner';
import { EYE, GLINT, MOUTH } from '../ui/buddy/still';

/** The looks it passes through on the way from every mistake to one. Each is happier than the one before, and none is the grin. */
const LADDER: { at: number; look: Look }[] = [
  { at: 0, look: LOOKS.surprised },
  { at: 0.3, look: { ...LOOKS.surprised, lsl: -8, lsr: -8, ltl: 0.08, ltr: 0.08, mw: 1.1, mb: -0.02, mwave: 0.12 } },
  { at: 0.6, look: { ...LOOKS.clear, mw: 1.3, mb: 0.34, mo: 0 } },
  { at: 1, look: { ...LOOKS.clear, elh: 2.3, erh: 2.3, ew: 1.55, my: 15.1, mw: 1.5, mb: 0.62, mo: 0.3 } },
];
const KEYS = Object.keys(LOOKS.clear) as (keyof Look)[];

/** How far the look at `score` is from where the engine holds the face. */
function shift(key: keyof Look, score: number) {
  const s = clamp(score, 0, 1);
  const i = Math.max(1, LADDER.findIndex((step) => step.at >= s));
  const [from, to] = [LADDER[i - 1]!, LADDER[i]!];
  return lerp(from.look[key], to.look[key], (s - from.at) / (to.at - from.at)) - LOOKS.surprised[key];
}

class FaceMotion extends BuddyMotion {
  /** How many of the mistakes are gone, 0 to 1, and how far the face has followed. */
  score = 0;
  private eased = 0;
  private speed = 0;
  /** The grin at the end, 0 to 1. */
  private joy = 0;

  /** It has no paper to fold, so it never performs a fold or idles. */
  override setCalm() {
    super.setCalm(true);
  }

  override step(dt: number): Pose {
    const p = super.step(dt);
    // The first step runs inside the engine's constructor, before the fields above exist.
    if (this.eased === undefined) return p;
    const out = p as unknown as Record<string, number>;
    const grin = this.mood === 'done' ? 1 : 0;
    this.joy = this.reduced ? grin : lerp(this.joy, grin, 1 - Math.exp(-6 * dt));
    // The last look is wider than the grin it has in a corner: nothing on the page is happier.
    out.mw! += 0.75 * this.joy;
    out.mb! += 0.4 * this.joy;
    out.mo! += 0.3 * this.joy;
    out.my! -= 0.2 * this.joy;
    if (this.mood === 'curious') {
      // Looking for something, so the mouth is shut and a little to one side.
      Object.assign(out, { mw: 1, mb: 0.12, mo: 0, mt: -0.3, my: out.my! + 0.5 });
      return p;
    }
    if (this.mood !== 'surprised') return p;
    if (this.reduced) {
      this.eased = this.score;
      this.speed = 0;
    } else {
      // A spring that goes a little too far and comes back, so that one fix is seen as one step.
      const h = Math.min(dt, 1 / 30);
      this.speed += ((this.score - this.eased) * 60 - this.speed * 7) * h;
      this.eased += this.speed * h;
    }
    // Where a clip has it smiling, the smile wins.
    const share = 1 - clamp(p.cl, 0, 1);
    for (const k of KEYS) if (k !== 'by') out[k]! += shift(k, this.eased) * share;
    return p;
  }
}

/** Which way a point pulls the eyes. The face is as wide as the page, so it looks further than the small one does. */
const pull = (d: number) => Math.sign(d) * Math.min(1, Math.abs(d)) ** 0.5;

/** Brings the face in `host` to life. site/proof.js tells it the score, where to look and whether the page is paused. */
export function pageFace(host: HTMLElement, wake: (ms?: number) => void) {
  const lost = host.dataset.pageFace === 'lost';
  const motion = new FaceMotion({ mood: lost ? 'curious' : 'surprised', reduced: true, calm: true });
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
  const look = () => {
    const [x, y] = (host.dataset.look ?? '').split(' ').map(Number);
    const at = y === undefined ? pointer : { x: x!, y };
    const r = svg.getBoundingClientRect();
    motion.look(at && { x: pull((at.x - r.left - r.width / 2) / innerWidth) * 1.2, y: pull((at.y - r.top - r.height / 2) / innerHeight) * 1.2 });
  };
  const read = () => {
    if (lost) return look();
    const [now, total] = (host.dataset.score ?? '1 1').split(' ').map(Number) as [number, number];
    motion.score = (total - now) / total;
    motion.setMood(host.hasAttribute('data-asleep') ? 'asleep' : now ? 'surprised' : 'done');
    wake();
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
  if (lost) search();
  else read();

  /** The 404: it looks in every corner for the page, and ends on the way home. */
  function search() {
    const home = document.querySelector('[data-way-home]')!.getBoundingClientRect();
    pointer = { x: home.left + home.width / 2, y: home.top + home.height / 2 };
    look();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const spots = [[1, 0.1], [0.9, 1], [0.05, 1], [0, 0]];
    wake(spots.length * 750 + 2500);
    spots.forEach(([x, y], i) => setTimeout(() => { host.dataset.look = `${innerWidth * x!} ${innerHeight * y!}`; }, 500 + i * 750));
    setTimeout(() => { host.dataset.look = ''; }, 500 + spots.length * 750);
  }
}
