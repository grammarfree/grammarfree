import { dart } from './dart';
import type { SculptDef } from '../ui/buddy/sculpt';

// ---------------------------------------------------------------- boat

/**
 * A sailboat with a pointed bow and stern. Its middle is the mast head: the sail is the pyramid
 * from there down to the deck, the deck is the diamond, and the four corner flaps are the two hull walls
 * which fall to the keel and rise again to the stem and the stern post.
 */
export const BOAT: SculptDef = dart({
  centre: [0, 0.56, 0],
  rings: [
    [[0.5, 0.38, 0, 0.05, -0.04], [0.6, 0.5, 0.3, 0.05, 0], [0.5, 0.62, 0, 0.05, 0.04]],
    [[0.5, 0, 0, 0.03, -0.2], [1, 0.5, 0.52, 0.1, 0], [0.5, 1, 0, 0.03, 0.2]],
  ],
  ne: { tip: [0.26, -0.2, -0.08], a: [0, -0.22, -0.1], b: [0.43, -0.02, -0.03] },
  se: { tip: [0.26, -0.2, 0.08], a: [0.43, -0.02, 0.03], b: [0, -0.22, 0.1] },
  notes: { shape: 'Open the hull and stand the sail' },
  view: { rx: -22, ry: 28, y: 0.4, s: 0.95 },
});

// ---------------------------------------------------------------- butterfly

/** A butterfly seen from the front: a slim body and a big and a small wing each side, raised in a V. */
export const BUTTERFLY: SculptDef = dart({
  centre: [0, 0.12, 0.07],
  rings: [
    [[0.5, 0.36, 0, 0.18, 0.075], [0.58, 0.5, 0.025, 0.05, 0.07], [0.5, 0.64, 0, -0.12, 0.04]],
    [[0.5, 0, 0, 0.3, 0.07], [1, 0.5, 0.05, -0.02, 0.03], [0.5, 1, 0, -0.34, 0]],
  ],
  ne: { tip: [0.62, 0.28, 0.17], a: [0.34, 0.5, 0.13], b: [0.52, 0.05, 0.13] },
  se: { tip: [0.4, -0.38, 0.12], a: [0.46, -0.1, 0.1], b: [0.17, -0.36, 0.07] },
  notes: { shape: 'Open the wings' },
  view: { rx: -6, ry: 14, y: 0, s: 1.05 },
});

// ---------------------------------------------------------------- lotus

/** A lotus opened: four pointed pockets standing round a dimple in the middle. */
export const LOTUS: SculptDef = dart({
  centre: [0, -0.22, 0],
  rings: [
    [[0.5, 0.36, 0, -0.12, -0.1], [0.64, 0.5, 0.1, -0.12, 0], [0.5, 0.64, 0, -0.12, 0.1]],
    [[0.5, 0, 0, -0.02, -0.2], [1, 0.5, 0.2, -0.02, 0], [0.5, 1, 0, -0.02, 0.2]],
  ],
  ne: { tip: [0.36, 0.3, -0.36], a: [0.1, 0.1, -0.3], b: [0.3, 0.1, -0.1] },
  se: { tip: [0.36, 0.3, 0.36], a: [0.3, 0.1, 0.1], b: [0.1, 0.1, 0.3] },
  notes: { shape: 'Fold the corners in and open the four petals' },
  view: { rx: -24, ry: 38, y: 0.1, s: 1.1 },
});
