/*
  Traditional models, folded in the order the diagrams give. Those worked on the diagonal are written in `at(across, down)`:
  the sheet stands on its corner, 0 across is its middle line, its side corners are at -1 and 1, and down runs from 0 at
  the top corner to 2 at the bottom one.
*/
import type { PoseDef, V2 } from '../ui/buddy/origami';
import type { SculptDef } from '../ui/buddy/sculpt';
import { Paper, parts, type Folded, type Part, type PlainFold } from './paper';

const at = (across: number, down: number): V2 => [(down + across) / 2, (down - across) / 2];
/** The same fold on the other side of the middle line. */
const twin = (f: PlainFold): PlainFold => {
  const over = ([x, y]: V2): V2 => [y, x];
  return { ...f, from: over(f.from), to: over(f.to), toward: over(f.toward), ...(f.only && { only: parts(f.only).map((p) => p.map(over)) }) };
};
const both = (f: PlainFold): PlainFold[] => [f, twin(f)];
/** A level fold `down` the model; the part above it moves, or the part below. */
const level = (down: number, moves: 'above' | 'below', more: Partial<PlainFold> = {}): PlainFold => ({ from: at(-1, down), to: at(1, down), toward: at(0, moves === 'above' ? -1 : 3), ...more });

/** The four corners of the sheet, each with the paper up to the middle; and its two halves above and below. */
const TOP: Part = [at(0, 0), at(0.5, 0.5), at(0, 1), at(-0.5, 0.5)];
const RIGHT: Part = [at(0.5, 0.5), at(1, 1), at(0.5, 1.5), at(0, 1)];
const BOTTOM: Part = [at(0, 1), at(0.5, 1.5), at(0, 2), at(-0.5, 1.5)];
const UPPER: Part = [at(0, 0), at(1, 1), at(-1, 1)];
const LOWER: Part = [at(0, 2), at(1, 1), at(-1, 1)];

/** A model folded from `paper`. Working its folds out takes up to a second, so that waits until the model is first shown. */
const model = (label: string, paper: Paper): PoseDef => {
  let made: SculptDef | undefined;
  return {
    label,
    creases: [],
    get sculpt() {
      return (made ??= paper.sculpture());
    },
    view: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    pad: 0,
    faceless: true,
    pace: 0.45,
  };
};

/** Where a line that halves an eighth turn leaves a side: tan 22.5. */
const T = Math.SQRT2 - 1;

export const CUP = model('Cup', new Paper({ back: true, diamond: true })
  .fold('Fold the bottom corner up to the top', [level(1, 'below')])
  .fold('Fold the left corner across to the right edge, its top edge level', [{ from: at(-T, T), to: at((T - 1) * (1 - T) / 2, 1), toward: at(-1, 1) }])
  .fold('Fold the right corner across to the left', [twin({ from: at(-T, T), to: at((T - 1) * (1 - T) / 2, 1), toward: at(-1, 1) })])
  .fold('Fold the front flap down over the cup', [level(T, 'above', { only: LOWER })])
  .fold('Fold the back flap down behind', [level(T, 'above', { only: UPPER, angle: -180 })]));

/** The paper that ends up as the right horn. */
const HORN: Part = [at(0.5, 0.5), at(1, 1), at(0.5, 1.5)];

export const HELMET = model('Samurai helmet', new Paper({ back: true, diamond: true })
  .crease('Fold it in half down the middle and open it again', [{ from: at(0, 0), to: at(0, 2), toward: at(-1, 1) }])
  .fold('Fold the top corner down to the bottom', [level(1, 'above')])
  .fold('Fold both sides down to the bottom corner', both({ from: at(0, 1), to: at(0.5, 1.5), toward: at(1, 1) }))
  .fold('Fold both tips up to the top', both(level(1.5, 'below', { only: RIGHT })))
  .fold('Fold the horns out', both({ from: at(0, 1.5), to: at(0.16, 1.16), toward: at(0, 1), only: HORN }))
  .fold('Fold the front corner up, a little short of the top', [level(1.63, 'below', { only: TOP })])
  .fold('Fold the brim up', [level(1.5, 'below', { only: TOP })])
  .fold('Fold the back corner up behind', [level(1.5, 'below', { only: BOTTOM, angle: -180 })]));

export const CICADA = model('Cicada', new Paper({ back: true, diamond: true })
  .fold('Fold the bottom corner up to the top', [level(1, 'below')])
  .fold('Fold both side corners up to the top', both({ from: at(0, 1), to: at(0.5, 0.5), toward: at(1, 1) }))
  .fold('Fold the two tips down and out for the wings', both({ from: at(0.5, 0.5), to: at(0, 0.6), toward: at(0, 0), only: RIGHT }))
  .fold('Fold the front corner down', [level(0.38, 'above', { only: BOTTOM })])
  .fold('Fold the back corner down, a stripe short of it', [level(0.31, 'above', { only: TOP })])
  .fold('Fold the top edge down for the head', [level(0.4, 'above')])
  .fold('Fold both sides behind', both({ from: at(0.24, 0.4), to: at(0.36, 1.3), toward: at(1, 0.5), angle: -180 })));

/** All of the cat's paper but its ears. */
const NOT_EARS: readonly Part[] = [TOP, BOTTOM, ...[0.5, 1.5].flatMap((k) => [-1, 1].map((s): Part => [at(0, 1), at(0.5 * s, k), at(0.3 * s, 1)]))];

export const CAT = model('Cat', new Paper({ back: true, diamond: true })
  .fold('Fold the top corner down to the bottom', [level(1, 'above')])
  .fold('Fold both sides down to the bottom corner', both({ from: at(0, 1), to: at(0.5, 1.5), toward: at(1, 1) }))
  .fold('Fold both tips up and out for the ears', both({ from: at(0.5, 1.5), to: at(0, 1.3), toward: at(0, 2), only: RIGHT }))
  .fold('Fold the top corner down to where the ears meet', [level(1.15, 'above', { only: NOT_EARS })])
  .turn()
  .fold('Fold the front corner up for the muzzle', [level(1.62, 'below', { only: BOTTOM })])
  .fold('Fold its tip down for the nose', [level(1.36, 'above', { only: [at(0, 2), at(0.38, 1.62), at(-0.38, 1.62)] })])
  .fold('Fold the last corner up behind', [level(1.62, 'below', { only: TOP, angle: -180 })]));

/** The four quarters of a square, by the signs of their corners. */
const quarters = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

const pinwheel = (sides: readonly number[]): Folded[] => {
  const p = (sx: number, sy: number, x: number, y: number): V2 => [0.5 + sx * x, 0.5 + sy * y];
  return [
    ...[-1, 1].flatMap((sy): Folded[] => [[p(-1, sy, sides.includes(-1) ? 0.25 : 0.5, 0.25), p(1, sy, sides.includes(1) ? 0.25 : 0.5, 0.25)]]),
    ...sides.map((sx): Folded => [p(sx, -1, 0.25, 0.25), p(sx, 1, 0.25, 0.25)]),
    ...quarters.filter(([sx]) => sides.includes(sx)).flatMap(([sx, sy]): Folded[] => [
      [p(sx, sy, 0.25, 0.25), p(sx, sy, 0, 0.5), -180],
      [p(sx, sy, 0.25, 0.25), p(sx, sy, 0.5, 0.5)],
    ]),
  ];
};

export const PINWHEEL = model('Pinwheel', new Paper({ back: true })
  .crease('Fold it in half both ways and open it again', [{ from: [0.5, 0], to: [0.5, 1], toward: [0, 0.5] }, { from: [0, 0.5], to: [1, 0.5], toward: [0.5, 0] }])
  .crease('Fold both sides to the middle and open them again', [{ from: [0.25, 0], to: [0.25, 1], toward: [0, 0.5] }, { from: [0.75, 0], to: [0.75, 1], toward: [1, 0.5] }])
  .fold('Fold the top and bottom edges to the middle', [{ from: [0, 0.25], to: [1, 0.25], toward: [0.5, 0] }, { from: [0, 0.75], to: [1, 0.75], toward: [0.5, 1] }])
  .crease('Crease both diagonals', [{ from: [0.25, 0.25], to: [0.75, 0.75], toward: [0, 1] }, { from: [0.75, 0.25], to: [0.25, 0.75], toward: [1, 1] }])
  .reform('Pull the left corners out and press the edge to the middle', { creases: pinwheel([-1]), still: [0.55, 0.52] })
  .reform('Do the same on the right', { creases: pinwheel([-1, 1]), still: [0.55, 0.52] })
  .fold('Fold the top left flap down to the left', [{ from: [0.25, 0.25], to: [0.5, 0.5], toward: [0.5, 0], only: [[0, 0], [0.5, 0], [0, 0.5]] }])
  .fold('Fold the bottom right flap up to the right', [{ from: [0.75, 0.75], to: [0.5, 0.5], toward: [0.5, 1], only: [[1, 1], [0.5, 1], [1, 0.5]] }]));

/** The creases of a masu box with its sides stood up, and one end or both: 1 stood up, 2 with its flap over the wall, 3 with it tucked in. */
const box = (top: number, bottom: number): Folded[] => {
  const end = (state: number, down: (d: number) => number): Folded[] => {
    const p = (a: number, d: number) => at(a, down(d));
    const over = state > 2 ? 180 : 90;
    if (!state) return [-1, 1].map((s): Folded => [p(0.25 * s, 0.25), p(0.25 * s, 0.75), 90]);
    return [
      [p(-0.25, 0.75), p(0.25, 0.75), 90],
      ...[-1, 1].flatMap((s): Folded[] => [
        [p(0.25 * s, 0.25), p(0.25 * s, 0.75)],
        [p(0.25 * s, 0.75), p(0.5 * s, 0.75), 90],
        [p(0.5 * s, 0.75), p(0.75 * s, 0.75), -90],
        [p(0.25 * s, 0.75), p(0.5 * s, 0.5), -180],
      ]),
      // Over the wall the flap is level first, then flat inside, its tip on the floor. Its two sides lie the other way up.
      ...(state > 1 ? [[p(-0.25, 0.5), p(0.25, 0.5), over] as Folded, ...[-1, 1].map((s): Folded => [p(0.25 * s, 0.5), p(0.5 * s, 0.5), -over])] : []),
      ...(state > 2 ? [[p(-0.25, 0.25), p(0.25, 0.25), -90] as Folded] : []),
    ];
  };
  return [
    ...[-1, 1].flatMap((s): Folded[] => [[at(0.25 * s, 0.75), at(0.25 * s, 1.25), 90], [at(0.5 * s, 0.5), at(0.5 * s, 1.5)], [at(0.75 * s, 0.75), at(0.75 * s, 1.25), -90]]),
    ...end(top, (d) => d),
    ...end(bottom, (d) => 2 - d),
  ];
};
const SQUARE = { pre: -45 };
const BOX = { pre: -45, rx: -48, rz: -20 };

export const MASU = model('Masu box', new Paper({ back: true })
  .crease('Fold it in half both ways and open it again', [{ from: [0.5, 0], to: [0.5, 1], toward: [0, 0.5] }, { from: [0, 0.5], to: [1, 0.5], toward: [0.5, 0] }])
  .fold('Fold all four corners to the middle', ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map((c) => ({ from: [0.5, c[1]], to: [c[0], 0.5], toward: c })))
  .fold('Turn it straight', [], { view: SQUARE })
  .crease('Fold the top and bottom edges to the middle and open them again', [level(0.75, 'above'), level(1.25, 'below')])
  .crease('Fold both sides to the middle and open them again', both({ from: at(0.25, 0), to: at(0.25, 2), toward: at(1, 1) }))
  .fold('Open the top and bottom corners out', [level(0.5, 'below', { only: [at(0, 0), at(0.5, 0.5), at(-0.5, 0.5)] }), level(1.5, 'above', { only: [at(0, 2), at(0.5, 1.5), at(-0.5, 1.5)] })])
  .fold('Stand both sides up', both({ from: at(0.25, 0), to: at(0.25, 2), toward: at(1, 1), angle: 90 }), { view: BOX })
  .reform('Stand the far end up; its corners fold in', { creases: box(1, 0), still: at(0.02, 1.01) })
  .reform('Fold it over the wall', { creases: box(2, 0), still: at(0.02, 1.01) })
  .reform('Tuck it down inside, its tip on the floor', { creases: box(3, 0), still: at(0.02, 1.01) })
  .reform('Stand the near end up', { creases: box(3, 1), still: at(0.02, 1.01) })
  .reform('Fold it over the wall as well', { creases: box(3, 2), still: at(0.02, 1.01) })
  .reform('Tuck it down inside', { creases: box(3, 3), still: at(0.02, 1.01) }));

/** Half of the angle T halves: tan 11.25. */
const U = Math.tan(Math.PI / 16);
/** The swan's paper fans out from its bottom corner in eight pleats: the near end of each is its neck, the rest its body. */
const fromTip = (pleat: number, far: number): V2 => at(far * Math.sin((pleat * Math.PI) / 16), 2 - far * Math.cos((pleat * Math.PI) / 16));
/** Where a level fold that far from the tip crosses a pleat's edge. */
const across = (pleat: number, far: number) => fromTip(pleat, pleat % 2 ? far / Math.cos(Math.PI / 16) : far);
const waist = (pleat: number) => across(pleat, 1);
const PLEATS = [-4, -3, -2, -1, 0, 1, 2, 3];
const NECK: readonly Part[] = PLEATS.map((i) => [at(0, 2), waist(i), waist(i + 1)]);
const BODY: readonly Part[] = PLEATS.map((i) => [waist(i), waist(i + 1), fromTip(i + 1, 3), fromTip(i, 3)]);
/** How far the swan's neck is pulled up from its back, and its head out from its neck, in degrees. */
const LIFT = 75;
const NOD = 65;
const HEAD = 0.28;
/** The neck without its head. */
const THROAT: readonly Part[] = PLEATS.map((i) => [across(i, HEAD), waist(i), waist(i + 1), across(i + 1, HEAD)]);
/** A line that swings a flap by `angle` about the point `from` on its folded edge, on a strip that runs off at `lean` to the model's back. */
const swing = ([across, down]: V2, lean: number, angle: number): { from: V2; to: V2 } => {
  const a = ((lean + angle / 2) * Math.PI) / 180;
  return { from: at(across, down), to: at(across - Math.cos(a), down - Math.sin(a)) };
};
const NAPE: V2 = [(1 - HEAD) * Math.sin((LIFT * Math.PI) / 180), 1 - (1 - HEAD) * Math.cos((LIFT * Math.PI) / 180)];

export const SWAN = model('Swan', new Paper({ back: true, diamond: true })
  .crease('Fold it in half down the middle and open it again', [{ from: at(0, 0), to: at(0, 2), toward: at(-1, 1) }])
  .fold('Fold both lower edges to the middle', both({ from: at(0, 2), to: at(T * 2, 0), toward: at(1, 1) }))
  .turn()
  .fold('Fold the lower edges to the middle again', both({ from: at(0, 2), to: at(U * 2, 0), toward: at(1, 1) }))
  .fold('Fold the bottom point up to the top for the neck', [level(1, 'below')])
  .fold('Fold its tip down for the head', [level(HEAD, 'above', { only: NECK })])
  .turn()
  .fold('Fold it in half, the neck outside', [{ from: at(0, 0), to: at(0, 2), toward: at(1, 1) }])
  .fold('Turn it on its side', [], { view: { rz: -78 } })
  .reform('Pull the neck up and press it flat', { folds: [{ ...swing([0, 1], 0, LIFT), only: BODY }], opens: [{ from: at(-1, 1), to: at(1, 1) }], still: at(-0.02, 0.6), loose: true })
  .reform('Pull the head out and press it flat', { folds: [{ ...swing(NAPE, LIFT, -NOD), only: THROAT }], opens: [{ from: at(...NAPE), to: swing(NAPE, LIFT, 0).to }], still: at(-0.02, 0.6), loose: NECK }));

/** Where the crane's petal folds hinge: the far end of a line that halves an eighth turn, on the edge of its square base. */
const HIP = 1 - Math.SQRT1_2;
/** The left and right quarters of the sheet, and the halves of the top and bottom ones on that side: the front of the base, and its back. */
const face = (s: number) => ({
  top: [at(0, 0), at(0, 1), at(0.5 * s, 0.5)] as Part,
  mid: [at(0, 1), at(0.5 * s, 0.5), at(s, 1), at(0.5 * s, 1.5)] as Part,
  low: [at(0, 2), at(0, 1), at(0.5 * s, 1.5)] as Part,
  wing: [at(HIP * s, 1 - HIP), at(0.5 * s, 0.5), at(s, 1), at(0.5 * s, 1.5), at(HIP * s, 1 + HIP)] as Part,
});
const [FRONT, BACK] = [face(1), face(-1)];
/** The creases on one side of the crane's base: left flat, squashed to a square, or petal folded. */
const side = (s: number, state: 'half' | 'square' | 'petal'): Folded[] => {
  const [c, tip, q, p] = [at(0, 1), at(s, 1), at(HIP * s, 1 + HIP), at(HIP * s, 1 - HIP)];
  if (state === 'half') return [[c, tip]];
  if (state === 'square') return [[c, at(0.5 * s, 0.5)], [c, at(0.5 * s, 1.5)]];
  return [[c, q], [c, p], [q, p, -180], [tip, q], [tip, p], [at(0, 2), q], [at(0, 0), p]];
};
const spine: Folded[] = [[at(0, 0), at(0, 1), -180], [at(0, 1), at(0, 2), -180]];
/** The folds that shape one face: the lower edges to the middle, then the top down. */
const kite = (right: readonly Part[], left: readonly Part[]): PlainFold[] => {
  const edge: PlainFold = { from: at(0, 2), to: at(T * 2, 0), toward: at(1, 1.4), only: right };
  return [edge, { ...twin(edge), only: left }];
};
const slim = (right: readonly Part[], left: readonly Part[]): PlainFold[] => kite(right, left).map((f, i) => ({ ...f, to: at(i ? -U * 2 : U * 2, 0) }));
/** The crane's neck and tail swing up on a line that starts here, down the middle, and slopes by half the angle they lean out by. */
const LEG = 1.39;
const LEAN = (36 * Math.PI) / 180;
const leg = (s: number) => ({ from: at(0, LEG), to: at(s * 0.5, LEG + 0.5 * Math.tan(LEAN / 2)) });
/** The head bends forward across the neck, this far from its tip. */
const BEAK = 0.24;
const beak = (() => {
  const [a, d] = [(2 - LEG - BEAK) * Math.sin(LEAN), LEG - (2 - LEG - BEAK) * Math.cos(LEAN)];
  const way = LEAN + (60 * Math.PI) / 180;
  const reach = (t: number) => at(a + t * Math.sin(way), d - t * Math.cos(way));
  return { from: reach(0), to: reach(0.15) };
})();

/** The two corners of the sheet that make the crane's neck and tail. */
const NECKS: readonly Part[] = [[at(0, 2), at(0.6, 1.4), at(-0.6, 1.4)], [at(0, 0), at(0.6, 0.6), at(-0.6, 0.6)]];

export const CRANE = model('Crane, step by step', new Paper({ back: true, diamond: true })
  .fold('Fold the top corner down to the bottom', [level(1, 'above')])
  .fold('Fold it in half again', [{ from: at(0, 0), to: at(0, 2), toward: at(1, 1) }])
  .reform('Lift the top flap, open it and squash it to a square', { creases: [...side(-1, 'half'), ...side(1, 'square'), spine[0]!], still: at(-0.3, 1.4) })
  .turn()
  .fold('Fold the flap over', [{ from: at(0, 0), to: at(0, 2), toward: at(1, 1), only: [at(0, 0), at(-1, 1), at(0, 2)] }])
  .reform('Open it and squash it to a square as well', { creases: [...side(-1, 'square'), ...side(1, 'square'), ...spine], still: at(0.2, 1.3) })
  .crease('Fold the lower edges to the middle and open them again', kite([BACK.mid, BACK.top], [BACK.mid, BACK.low]))
  .crease('Fold the top down and open it again', [level(1 + HIP, 'above')])
  .reform('Lift the bottom corner all the way up; the sides fold in', { creases: [...side(-1, 'petal'), ...side(1, 'square'), ...spine], still: at(0.2, 1.3) })
  .turn()
  .crease('Fold the lower edges to the middle and open them again', kite([FRONT.mid, FRONT.low], [FRONT.mid, FRONT.top]))
  .reform('Lift this corner up in the same way', { creases: [...side(-1, 'petal'), ...side(1, 'petal'), ...spine], still: at(0.02, 1.3) })
  .fold('Fold the lower edges to the middle, to slim the legs', slim([FRONT.mid, FRONT.low], [FRONT.mid, FRONT.top]))
  .turn()
  .fold('Slim them on this side too', slim([BACK.mid, BACK.top], [BACK.mid, BACK.low]))
  .turn()
  .crease('Fold each leg up to its side and open it again', [{ ...leg(1), toward: at(0.05, 1.9) }, { ...leg(-1), toward: at(-0.05, 1.9) }])
  .reform('Fold one leg up inside for the neck', { folds: [leg(1)], inside: true, still: at(0.02, 1.1), loose: true })
  .reform('Fold the other up inside for the tail', { folds: [leg(-1)], inside: true, still: at(0.02, 1.1), loose: true })
  .reform('Fold its tip down inside for the head', { folds: [beak], inside: true, still: at(0.02, 1.1), loose: NECKS })
  .fold('Fold the wings down', [level(1.17, 'above', { only: FRONT.wing, angle: 80 }), level(1.17, 'above', { only: BACK.wing, angle: -80 })], { view: { rx: 28, ry: -28 } }));
