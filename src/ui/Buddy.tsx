/*
  The buddy: a small sticky note whose face shows how the writing is going.
  It is the one character in the product; everything around it stays quiet.
  The face, the paper and its props are alive (src/ui/buddy): springs,
  hand-keyed clips, blinks, origami folds and eyes that follow the pointer or
  the caret. The paper is drawn as one slot per facet, each with the face (a
  shared <defs> group) printed on it through its own clip.
*/

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BuddyMotion, poseFor, CREASE, HALO, type Mood, type PoseName, PENCIL, RIDGE, SPARK_PATH, SQUARE, Z_PATH } from './buddy/character';
import { MAGNIFIER, THOUGHT_DOODLES } from './buddy/face';
import { build } from './buddy/origami';
import { buddyId } from './buddy/ids';
import { EYE, GLINT, LEAF, LEAF_STROKE, MAGNIFIER_HANDLE, MAGNIFIER_LENS, MAGNIFIER_SHINE, ideaDoodleStyle, MOUTH, SEAM_STROKE, sheet } from './buddy/still';
import { kick, mount, prefersCalm, prefersStill, type Mounted } from './buddy/runner';

export type { Mood };

interface BuddyProps {
  mood: Mood;
  size?: number;
  class?: string;
  /** How many suggestions it is holding: a rise gives it a small hop, a fall a tick. */
  count?: number;
  /** Hold still whatever the system or the settings say. */
  still?: boolean;
  /** Let the eyes follow the pointer. */
  look?: boolean;
  /** Squash under a press, wave hello and fan the pad behind it when the pointer arrives. */
  react?: boolean;
  /** A point in the viewport to keep an eye on, such as the caret while the user types. */
  watch?: { x: number; y: number } | null;
  /** Where it sits; a change means it moved out of the way, and it hops. */
  place?: string;
  /** Hold the paper in one fold whatever the mood (the buddy lab). */
  pose?: PoseName | null;
  /** With a pose held: how far through its folds the paper is, 0 to 1 (the buddy lab's scrubber). */
  scrub?: number | null;
  /** Changes when the held model's definition was edited in memory (the buddy lab's editor), so the paper redraws. */
  rev?: number;
  /** Seconds the mood had already lasted when this buddy mounted, so one remounted mid-celebration does not start it over. */
  since?: number;
}

/** The buddy at `size` pixels. It's decorative; label its button or container instead. */
export function Buddy({ mood, size = 24, class: cls, count = 0, still = false, look = true, react = false, watch, place, pose = null, scrub = null, rev = 0, since = 0 }: BuddyProps) {
  const svg = useRef<SVGSVGElement>(null);
  const motion = useRef<BuddyMotion | null>(null);
  const mounted = useRef<Mounted | null>(null);
  const latest = useRef(mood);
  latest.current = mood;
  const begun = useRef(since);
  begun.current = since;
  const pinned = useRef(pose);
  pinned.current = pose;
  const scrubbed = useRef(scrub);
  scrubbed.current = scrub;
  const seen = useRef(count);
  const where = useRef(place);
  const id = useMemo(buddyId, []);
  const [total, setTotal] = useState(() => build(pose ?? poseFor(mood, { since })).facets.length);
  const [width, setWidth] = useState(size);
  const slots = useMemo(() => Array.from({ length: total }, (_, i) => i), [total]);
  /** Big enough for shadows to read; a 16 to 32 pixel buddy would only pay for them. */
  const depth = width >= 56;

  // Created before the first paint, so it never flashes an unposed note.
  useLayoutEffect(() => {
    const m = new BuddyMotion({
      mood: latest.current,
      seed: (Math.random() * 2 ** 32) >>> 0,
      reduced: still || prefersStill(),
      calm: prefersCalm(),
      intro: true,
      since: begun.current,
    });
    m.hold(pinned.current, scrubbed.current);
    motion.current = m;
    mounted.current = mount(svg.current!, m, { look, still, setTotal, setWidth });
    return () => {
      mounted.current?.stop();
      mounted.current = motion.current = null;
    };
  }, [still, look]);

  useLayoutEffect(() => mounted.current?.refresh(), [total, width, size]);

  useEffect(() => {
    motion.current?.setMood(mood);
    kick();
  }, [mood]);

  useEffect(() => {
    motion.current?.hold(pose, scrub);
    kick();
  }, [pose, scrub, rev]);

  // A model redefined in the buddy lab may be cut into a different number of slots.
  useLayoutEffect(() => {
    if (rev) mounted.current?.refresh();
  }, [rev]);

  useEffect(() => {
    if (count > seen.current) motion.current?.bump();
    else if (count < seen.current) motion.current?.tick();
    seen.current = count;
    kick();
  }, [count]);

  useEffect(() => {
    if (watch) mounted.current?.watch(watch);
  }, [watch?.x, watch?.y]);

  useEffect(() => {
    if (place !== where.current) motion.current?.dodge();
    where.current = place;
    kick();
  }, [place]);

  const press = (down: boolean) => () => {
    motion.current?.pressed(down);
    kick();
  };
  const enter = () => {
    motion.current?.greet();
    motion.current?.peek(true);
    kick();
  };
  const leave = () => {
    motion.current?.pressed(false);
    motion.current?.peek(false);
    kick();
  };

  return (
    <svg
      ref={svg}
      class={`gf-buddy ${cls ?? ''}`}
      data-mood={mood}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      onPointerEnter={react ? enter : undefined}
      onPointerDown={react ? press(true) : undefined}
      onPointerUp={react ? press(false) : undefined}
      onPointerLeave={react ? leave : undefined}
      onPointerCancel={react ? leave : undefined}
    >
      <defs>
        <g id={`${id}-face`}>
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
        {slots.map((i) => (
          <clipPath key={i} id={`${id}-c${i}`}>
            <path data-part={`c${i}`} />
          </clipPath>
        ))}
        {depth && (
          <>
            <filter id={`${id}-blur`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="0.45" />
            </filter>
            {slots.map((i) => (
              <clipPath key={i} id={`${id}-k${i}`}>
                <path data-part={`k${i}`} />
              </clipPath>
            ))}
          </>
        )}
      </defs>
      <g data-part="rig">
        <path data-part="sheet1" d={SQUARE} style={sheet(86, 'b')} />
        <path data-part="sheet0" d={SQUARE} style={sheet(93, 'a')} />
        {depth && <path data-part="ground" fill="#000" filter={`url(#${id}-blur)`} display="none" />}
        <path data-part="silhouette" fill="none" stroke={HALO.stroke} stroke-linejoin="round" display="none" />
        {slots.map((i) => (
          <g key={i} data-part={`s${i}`}>
            <path data-part={`p${i}`} style={LEAF} stroke-width={LEAF_STROKE} stroke-linejoin="round" />
            {depth && (
              // What falls on the panel, clipped to it: the shadows of the panels above, blurred within the receiving panel.
              <g data-part={`h${i}`} clip-path={`url(#${id}-k${i})`} display="none">
                <path data-part={`ha${i}`} fill="#000" filter={`url(#${id}-blur)`} />
              </g>
            )}
            <path data-part={`q${i}`} fill="none" />
            <path data-part={`r${i}`} fill={CREASE} opacity={RIDGE.opacity} />
            <path data-part={`w${i}`} />
            <path data-part={`e${i}`} stroke-width={SEAM_STROKE} stroke-linejoin="round" stroke-linecap="round" fill="none" />
            <use data-part={`f${i}`} href={`#${id}-face`} clip-path={`url(#${id}-c${i})`} />
          </g>
        ))}
        {/* The note's own outline round a sheet that is cut into panels but still lies flat (see `rimPath`). */}
        <path data-part="rim" fill="none" stroke={HALO.stroke} stroke-width={HALO.width} stroke-linejoin="round" display="none" />
        <g data-part="magnifier">
          <circle cx={MAGNIFIER.lens.x} cy={MAGNIFIER.lens.y} r={MAGNIFIER.lens.r} style={MAGNIFIER_LENS} />
          <path d={MAGNIFIER.handle} style={MAGNIFIER_HANDLE} />
          <path d={MAGNIFIER.shine} style={MAGNIFIER_SHINE} />
        </g>
        <g data-part="ideas">
          {THOUGHT_DOODLES.positions.map((pos, i) => {
            const doodle = THOUGHT_DOODLES.doodles[i % THOUGHT_DOODLES.doodles.length]!;
            return (
              <g key={i} data-part={`idea${i}`} transform={`translate(${pos.x} ${pos.y}) scale(${pos.scale}) rotate(${pos.rot})`}>
                <path d={doodle.d} style={ideaDoodleStyle(doodle.color, doodle.fill)} />
              </g>
            );
          })}
        </g>
        <g data-part="marks">
          <path data-part="ink" class="ink" pathLength="1" stroke-dasharray="1" />
          <g data-part="pencil" class="pencil">
            <path class="pencil-body" d={PENCIL.body} />
            <path class="pencil-cap" d={PENCIL.cap} />
            <path class="pencil-wood" d={PENCIL.wood} />
            <path class="pencil-lead" d={PENCIL.lead} />
          </g>
        </g>
        <path data-part="z1" class="zz" d={Z_PATH} />
        <path data-part="z2" class="zz" d={Z_PATH} />
        <circle data-part="dot0" class="thought" />
        <circle data-part="dot1" class="thought" />
        <circle data-part="dot2" class="thought" />
      </g>
      <path data-part="spark0" class="spark" d={SPARK_PATH} />
      <path data-part="spark1" class="spark" d={SPARK_PATH} />
      <path data-part="spark2" class="spark" d={SPARK_PATH} />
      <path data-part="spark3" class="spark" d={SPARK_PATH} />
    </svg>
  );
}
