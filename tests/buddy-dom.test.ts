/*
  The contract between what the engine writes and what the components draw. `describe()` returns a frame keyed by
  `part:attribute`; `runner.ts` sets each on the element with that `data-part` and silently drops a key no element
  answers to, so a mistyped key or a part nobody writes is invisible until someone looks at the page. This suite
  reads the parts Buddy.tsx really mounts (its hooks stubbed, so it runs without a DOM) and holds the two together.
*/
import { describe as suite, expect, it, vi } from 'vitest';

vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => [typeof init === 'function' ? init() : init, () => {}],
  useRef: (current: unknown) => ({ current }),
  useMemo: (make: () => unknown) => make(),
  useEffect: () => {},
  useLayoutEffect: () => {},
}));

import { Buddy } from '../src/ui/Buddy';
import { BuddyMotion, describe } from '../src/ui/buddy/character';
import { MOODS } from '../src/ui/buddy/clips';
import { POSE_NAMES } from '../src/lab/models';

import { stillBuddy } from '../src/ui/buddy/still';
import { SCENARIOS, shotsOf } from './helpers/buddy-play';

type Node = { type?: unknown; props?: Record<string, unknown> & { children?: unknown } };

/** Every element Buddy.tsx mounts with a `data-part`, by part: its tag. */
function partsOf(size: number): Map<string, string> {
  const parts = new Map<string, string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const { type, props } = node as Node;
    const part = props?.['data-part'];
    if (typeof part === 'string') {
      expect(parts.has(part), `two elements answer to ${part}`).toBe(false);
      parts.set(part, String(type));
    }
    walk(props?.children);
  };
  for (const pose of POSE_NAMES) {
    const all = new Map(parts);
    parts.clear();
    walk(Buddy({ mood: 'clear', size, pose }));
    for (const [part, tag] of all) parts.set(part, tag);
  }
  return parts;
}

/** Every `part:attribute` the engine writes: each mood at rest, every model through its folds, and what the product plays. */
function written(): Set<string> {
  const keys = new Set<string>();
  const add = (f: Record<string, string>) => Object.keys(f).forEach((k) => keys.add(k));
  for (const mood of MOODS) add(describe(new BuddyMotion({ mood, reduced: true }).pose));
  for (const name of POSE_NAMES) {
    const m = new BuddyMotion({ mood: 'clear', reduced: true });
    for (const t of [0, 0.1, 0.5, 0.9, 1]) {
      m.hold(name, t);
      add(describe(m.step(0)));
    }
  }
  for (const sc of SCENARIOS) for (const shot of shotsOf(sc.name)) add(shot.frame);
  return keys;
}

/** Parts that only exist where the buddy is big enough for depth to read (Buddy.tsx mounts them from 56 pixels up). */
const DEPTH = /^(ground|h\d+|ha\d+|hb\d+|k\d+)$/;
/** The attributes that only one kind of element takes. */
const ONLY: Record<string, string> = { d: 'path', r: 'circle', cx: 'circle', cy: 'circle' };

suite('what the engine writes and what Buddy.tsx mounts', { timeout: 30_000 }, () => {
  const keys = written();
  const split = (key: string) => [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] as const;

  it('every key the engine writes has an element to land on', () => {
    const large = partsOf(88);
    const lost = [...keys].filter((k) => !large.has(split(k)[0]));
    expect(lost).toEqual([]);
  });

  it('at corner sizes only the depth parts are left out', () => {
    const small = partsOf(24);
    const lost = [...new Set([...keys].map((k) => split(k)[0]).filter((part) => !small.has(part)))];
    expect(lost.filter((part) => !DEPTH.test(part))).toEqual([]);
    // And they really are left out: a corner buddy does not pay for shadows it cannot show.
    expect(lost.length).toBeGreaterThan(0);
  });

  it('writes each attribute to an element that takes it', () => {
    const large = partsOf(88);
    const wrong = [...keys].filter((k) => {
      const [part, attr] = split(k);
      return ONLY[attr] !== undefined && large.get(part) !== ONLY[attr];
    });
    expect(wrong).toEqual([]);
  });

  /**
   * The paper is drawn from a pool of numbered slots, and a frame only fills as many as its model has panels: a slot's
   * parts stand or fall together, so they are counted by kind (`p#`), not one by one.
   */
  const kind = (part: string) => part.replace(/^(s|p|h|ha|hb|k|q|r|w|e|f|c)\d+$/, '$1#');
  /** The parts Buddy.tsx mounts that no frame ever writes to. */
  const idle = () => {
    const driven = new Set([...keys].map((k) => kind(split(k)[0])));
    return [...new Set([...partsOf(88).keys()].map(kind))].filter((part) => !driven.has(part));
  };

  it('drives every mounted part, including each Ideas doodle', () => {
    expect(idle()).toEqual([]);
  });
});

suite('the still buddy and the live one', () => {
  it('draws the same face and paper for every mood', () => {
    for (const mood of MOODS) {
      const f = describe(new BuddyMotion({ mood, reduced: true }).pose);
      const svg = stillBuddy(mood, 't');
      // The rig, the face's placement and every eye and mouth path are the frame's own.
      for (const key of ['rig:transform', 'look:transform', 'eyes:transform', 'mouth:d', 'eyeL:d', 'eyeR:d', 'p0:d']) {
        expect(svg, `${mood} ${key}`).toContain(f[key]!);
      }
      // Reduced motion never shows a faceless fold: every still buddy keeps its face.
      expect(svg, mood).toContain('<use href="#t-face"');
    }
  });
});
