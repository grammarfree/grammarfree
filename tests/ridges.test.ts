/*
  The edges of the layers beneath a panel, pressed through it as ridges (`ridgesOf`). These are the small cases; the
  folds themselves are followed frame by frame in fold-continuity.test.ts.
*/
import { describe, expect, it } from 'vitest';
import { ridgesOf, type Ridge, type Sheetlet } from '../src/ui/buddy/layers';
import { EYE, LAYER, type V3 } from '../src/ui/buddy/mat';

type V2 = readonly [number, number];

/** A panel from its corners in space, seen as the engine sees it. */
function sheet(pts: V3[]): Sheetlet {
  const [a, b, c] = [pts[0]!, pts[1]!, pts[2]!];
  const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as const;
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(n[0]!, n[1]!, n[2]!);
  const mean = (k: number) => pts.reduce((sum, p) => sum + p[k]!, 0) / pts.length;
  return {
    pts,
    n: [n[0]! / len, n[1]! / len, n[2]! / len],
    c: [mean(0), mean(1), mean(2)],
    screen: pts.map(([x, y, z]) => [12 + ((x - 12) * EYE) / (EYE - z), 12 + ((y - 12) * EYE) / (EYE - z)] as const),
  };
}
const rect = (x0: number, y0: number, x1: number, y1: number, z = 0) => sheet([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
/** Every edge a raw edge of the sheet, drawn at full strength. */
const raw = (item: Sheetlet) => item.pts.map(() => 1);
const loose = (item: Sheetlet) => item.pts.map(() => -1);
/** How much line a panel's ridges come to: length times strength. */
const ink = (ridges: readonly Ridge[]) => ridges.reduce((sum, [a, b, weight]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]) * weight, 0);
/** How far outside a rectangle on screen a point is. */
const outside = ([x, y]: V2, { screen }: Sheetlet) => {
  const [xs, ys] = [screen.map((p) => p[0]), screen.map((p) => p[1])];
  return Math.max(Math.min(...xs) - x, x - Math.max(...xs), Math.min(...ys) - y, y - Math.max(...ys), 0);
};

describe('the edges of layers beneath', () => {
  it('leave no tick on a panel at the end of the crease its neighbour folds back along', () => {
    // The sheet's top left corner folds back, behind the rest, along the crease from the middle of the top edge to the
    // middle of the left one. The corner is not under the rest of the sheet: nothing of it is behind it yet.
    const rest = sheet([[12, 3.5, 0], [20.5, 3.5, 0], [20.5, 20.5, 0], [3.5, 20.5, 0], [3.5, 12, 0]]);
    const reach = 8.5 / Math.SQRT2;
    for (let deg = 1; deg <= 60; deg++) {
      const turn = (deg * Math.PI) / 180;
      const along = 7.75 - (reach * Math.cos(turn)) / Math.SQRT2;
      const corner = sheet([[along, along, -reach * Math.sin(turn)], [12, 3.5, 0], [3.5, 12, 0]]);
      const [onRest, onCorner] = ridgesOf([rest, corner], [[1, 1, 1, 1, 0.5], [1, 0.5, 1]], [[-1, -1, -1, -1, 1], [-1, 0, -1]]);
      // Its two raw edges, drawn a step inside their true place, once ran on past the crease: a quarter of a unit of
      // line on the rest of the sheet at each end of it, near full strength.
      expect(ink(onRest!), `on the rest, ${deg}° back`).toBeLessThan(0.005);
      expect(ink(onCorner!), `on the corner, ${deg}° back`).toBeLessThan(0.005);
    }
  });

  it('show a layer lying under a panel, a step inside its outline', () => {
    const [over, under] = [rect(2, 2, 22, 22), rect(6, 6, 18, 18, -LAYER)];
    const [onOver, onUnder] = ridgesOf([over, under], [raw(over), raw(under)], [loose(over), loose(under)]);
    expect(onUnder).toEqual([]);
    expect(onOver).toHaveLength(4);
    for (const [a, b, weight] of onOver!) {
      expect(weight).toBeGreaterThan(0.95);
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(11.9);
      // On the layer, 0.24 in from the edge it is the line of.
      for (const p of [a, b]) expect(outside(p, under)).toBeLessThan(1e-9);
      const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [[x0, y0], [x1, y1]] = [under.screen[0]!, under.screen[2]!];
      expect(Math.min(x - x0, x1 - x, y - y0, y1 - y)).toBeCloseTo(0.24, 6);
    }
  });

  it('keep the line of a layer seen as a sliver on the sliver', () => {
    // Narrower than the step its edges are drawn in by: each line went out of the far side of the layer.
    const [over, under] = [rect(2, 2, 22, 22), rect(6, 10, 18, 10.2, -LAYER)];
    const [onOver] = ridgesOf([over, under], [raw(over), raw(under)], [loose(over), loose(under)]);
    expect(onOver!.length).toBeGreaterThan(0);
    for (const [a, b] of onOver!) for (const p of [a, b]) expect(outside(p, under)).toBeLessThan(1e-9);
  });

  it('carry a ridge across the seam between two panels lying flat side by side', () => {
    const [left, right, under] = [rect(2, 2, 12, 22), rect(12, 2, 22, 22), rect(6, 6, 18, 18, -LAYER)];
    const [onLeft, onRight] = ridgesOf([left, right, under], [[1, 0, 1, 1], [1, 1, 1, 0], raw(under)], [[-1, 1, -1, -1], [-1, -1, -1, 0], loose(under)]);
    // The layer's top and bottom edges cross the seam: each panel draws its part a little past it, so no gap shows.
    const crossing = (ridges: readonly Ridge[]) => ridges.filter(([a, b]) => Math.abs(a[1] - b[1]) < 1e-6);
    expect(crossing(onLeft!)).toHaveLength(2);
    expect(crossing(onRight!)).toHaveLength(2);
    for (const [a, b] of crossing(onLeft!)) expect(Math.max(a[0], b[0])).toBeGreaterThan(12);
    for (const [a, b] of crossing(onRight!)) expect(Math.min(a[0], b[0])).toBeLessThan(12);
    expect(ink(onLeft!)).toBeCloseTo(ink(onRight!), 6);
  });

  it('weigh a tilted layer by how far under the panel it is where the line is drawn', () => {
    // A layer hinged along x = 6 and dropping away to the right: beneath the panel only from a little way in, and too
    // far beneath to show by its far edge.
    const over = rect(2, 2, 22, 22);
    const drop = (x: number) => -(x - 6) * 0.05;
    const under = sheet([[6, 6, drop(6)], [18, 6, drop(18)], [18, 18, drop(18)], [6, 18, drop(6)]]);
    const [onOver] = ridgesOf([over, under], [raw(over), raw(under)], [loose(over), loose(under)]);
    const near = onOver!.filter(([a, b]) => Math.max(a[0], b[0]) < 7);
    const far = onOver!.filter(([a, b]) => Math.min(a[0], b[0]) > 17);
    // By the hinge the line is a step in, 0.012 under the panel: there, but faint. By the far edge it is 0.59 under,
    // and nearly gone. Taken at the edge itself, the first was no layer beneath at all.
    expect(near).toHaveLength(1);
    expect(near[0]![2]).toBeGreaterThan(0.1);
    expect(near[0]![2]).toBeLessThan(0.4);
    expect(far).toHaveLength(1);
    expect(far[0]![2]).toBeLessThan(0.3);
  });

  it('weigh a layer seen nearly edge-on the same from one hair of a turn to the next', () => {
    // Both lie nearly along the line of sight, where depth runs far from evenly across the screen. A layer dropping
    // away under the panel is turned a little in its own plane. Its depth was once read off its corners by their
    // places on screen, and the line's strength jumped by a third of a unit of line within one of these steps.
    const lean = (pts: V3[]): V3[] => {
      const [cos, sin] = [Math.cos((85 * Math.PI) / 180), Math.sin((85 * Math.PI) / 180)];
      return pts.map(([x, y, z]) => [x, 12 + (y - 12) * cos - z * sin, (y - 12) * sin + z * cos]);
    };
    const over = sheet(lean([[4, 4, 0], [20, 4, 0], [20, 20, 0], [4, 20, 0]]));
    const inks: number[] = [];
    for (let k = -400; k <= 400; k++) {
      const twist = (k * 0.002 * Math.PI) / 180;
      const corner = (x: number, y: number): V3 => {
        const [u, v] = [(x - 12) * Math.cos(twist) - (y - 12) * Math.sin(twist), (x - 12) * Math.sin(twist) + (y - 12) * Math.cos(twist)];
        return [12 + u, 12 + v, -0.02 - (u + 6) * 0.05 - (v + 6) * 0.025];
      };
      const under = sheet(lean([corner(6, 6), corner(18, 6), corner(18, 18), corner(6, 18)]));
      inks.push(ink(ridgesOf([over, under], [raw(over), raw(under)], [loose(over), loose(under)])[0]!));
    }
    expect(Math.max(...inks)).toBeGreaterThan(5);
    for (let k = 1; k < inks.length; k++) expect(Math.abs(inks[k]! - inks[k - 1]!), `step ${k}`).toBeLessThan(0.05);
  });
});
