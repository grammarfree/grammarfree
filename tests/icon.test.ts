import { describe, expect, it } from 'vitest';
import { buddyShapes, iconSvg } from '../src/ui/buddy/icon';
import { parseTransform } from '../scripts/icon-template';
import { transformAttr } from '../src/ui/buddy/scene';
import { PAPERS } from '../src/ui/buddy/palette';

const close = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 6));

describe('parseTransform', () => {
  it('composes translate, scale and rotate about a point in order', () => {
    close(parseTransform('translate(2 3)'), [1, 0, 0, 1, 2, 3]);
    close(parseTransform('scale(2)'), [2, 0, 0, 2, 0, 0]);
    close(parseTransform('translate(1,1) scale(2 3)'), [2, 0, 0, 3, 1, 1]);
    // A quarter turn about (1, 0) carries the origin to (1, -1).
    const [a, b, c, d, e, f] = parseTransform('rotate(90 1 0)');
    close([a, b, c, d], [0, 1, -1, 0]);
    close([e, f], [1, -1]);
  });

  it('treats a missing transform as the identity', () => {
    close(parseTransform(), [1, 0, 0, 1, 0, 0]);
  });

  it('reads back the matrices the engine writes', () => {
    close(parseTransform('matrix(1 2 3 4 5 6) translate(1 0)'), [1, 2, 3, 4, 6, 8]);
    close(parseTransform('skewX(45)'), [1, 0, 1, 1, 0, 0]);
    close(parseTransform('skewY(45)'), [1, 1, 0, 1, 0, 0]);
    expect(transformAttr([['translate', 0.654, -0.35], ['rotate', 30, 12, 12], ['scale', 2]])).toBe('translate(0.654 -0.35) rotate(30 12 12) scale(2)');
    expect(transformAttr([['translate', 0.654, -0.35]], (x) => x.toFixed(1))).toBe('translate(0.7 -0.3)');
  });
});

describe('buddyShapes', () => {
  it('paints the note in the chosen paper while awake', () => {
    expect(buddyShapes('coral', 'clear')[0]!.fill).toBe(PAPERS.coral.paper);
  });

  it('fades the paper toward grey while asleep, keeping it light', () => {
    const fill = buddyShapes('lemon', 'asleep')[0]!.fill!;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16)) as [number, number, number];
    expect(fill).not.toBe(PAPERS.lemon.paper);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(60);
    expect(0.299 * r + 0.587 * g + 0.114 * b).toBeGreaterThan(180);
  });

  it('drops the fine detail at 16 pixels', () => {
    const full = buddyShapes('lemon', 'asleep');
    const small = buddyShapes('lemon', 'asleep', { small: true });
    expect(small.length).toBeLessThan(full.length);
    expect(small.some((s) => s.fill === '#fff')).toBe(false);
  });

  it('writes a square SVG cropped to the note', () => {
    const svg = iconSvg(buddyShapes('lemon', 'clear'));
    expect(svg).toMatch(/viewBox="2.5 2.5 19 19"/);
    expect(svg).toContain(PAPERS.lemon.paper);
  });
});
