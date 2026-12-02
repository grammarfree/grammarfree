import { describe, expect, it } from 'vitest';
import {
  addPiece, buddySpot, clipRect, inkPad, cutToScroller, fieldDrawable, intersectBoxes, intersects, placeAtWord, pointVisible,
  samplePoints, UNDERLINE_HEIGHT, underlineDrop, visibleParts, type Box, type Piece,
} from '../src/content/layout';

const box: Box = { left: 100, top: 100, right: 400, bottom: 200 };
const rect = (left: number, top: number, w: number, h = 18): Box => ({ left, top, right: left + w, bottom: top + h });

describe('clipping underlines to the visible box', () => {
  it('keeps a rect fully inside', () => {
    const r = rect(120, 120, 50);
    expect(intersects(r, box)).toBe(true);
    expect(clipRect(r, box)).toEqual(r);
  });

  it('cuts a word that runs past the right edge at the edge', () => {
    expect(clipRect(rect(380, 120, 60), box)).toEqual({ left: 380, top: 120, right: 400, bottom: 138 });
  });

  it('cuts a line scrolled half out of the top', () => {
    expect(clipRect(rect(120, 90, 50, 20), box)).toEqual({ left: 120, top: 100, right: 170, bottom: 110 });
  });

  it('drops rects outside the box, and slivers under a pixel tall', () => {
    expect(intersects(rect(120, 220, 50), box)).toBe(false);
    expect(clipRect(rect(120, 220, 50), box)).toBeNull();
    expect(intersects(rect(120, 199.5, 50), box)).toBe(false);
    expect(intersects(rect(410, 120, 50), box)).toBe(false);
  });

  it('keeps underlines inside an inner scroller', () => {
    // Cut at the sides and the top; the foot, where the underline goes, stays put.
    expect(cutToScroller(rect(380, 90, 60, 20), box)).toEqual({ left: 380, top: 100, right: 400, bottom: 110 });
    // A word whose foot hangs below the scroller would draw its underline below it.
    expect(cutToScroller(rect(120, 190, 50, 20), box)).toBeNull();
    // So is one scrolled so far out of the top that its underline would sit above the scroller.
    expect(cutToScroller(rect(120, 84, 50, 18), box)).toBeNull();
    expect(cutToScroller(rect(120, 120, 50), box)).toEqual(rect(120, 120, 50));
  });

  it('measures the whole underline, hover growth included, against the scroller', () => {
    // A word whose foot sits exactly on the bottom edge still hangs its underline below it.
    expect(cutToScroller(rect(120, 182, 50), box, -4)).toBeNull();
    // With room for the 7px line plus a pixel of growth, it stays.
    expect(cutToScroller(rect(120, 178, 50), box, -4)).not.toBeNull();
    expect(cutToScroller(rect(120, 177, 50), box, -4)).not.toBeNull();
    // A deeper drop (a font with a short descent) needs more room below.
    expect(cutToScroller(rect(120, 178, 50), box, -1)).toBeNull();
  });
});

describe('placing underlines under the baseline', () => {
  it('centres the line just under the baseline, whatever the font descent', () => {
    // The line's centre: rect foot + drop + half its height, less the descent, is the gap under the baseline.
    const gap = (descent: number, size: number) => underlineDrop(descent, size) + UNDERLINE_HEIGHT / 2 + descent;
    expect(gap(5.4, 17)).toBeCloseTo(4);
    expect(gap(3.2, 15)).toBeCloseTo(4);
    expect(gap(9, 40)).toBeCloseTo(8.8);
    // A deep descent pulls the line up the rect; a shallow one lets it sit lower.
    expect(underlineDrop(5.4, 17)).toBeLessThan(underlineDrop(3.2, 17));
  });

  it('joins formatted runs into one stroke where their underlines meet at one height', () => {
    const pieces: Piece[] = [];
    addPiece(pieces, rect(100, 100, 30), -4);
    // A bold word right after, same baseline and depth: one piece.
    addPiece(pieces, rect(130, 100, 40), -4);
    expect(pieces).toEqual([{ box: { left: 100, top: 100, right: 170, bottom: 118 }, drop: -4 }]);
    // Large text on the same line sits its line deeper (0.22em), so it keeps its own piece.
    addPiece(pieces, rect(170, 92, 40, 30), -3.6);
    expect(pieces).toHaveLength(2);
    expect(pieces[1]!.drop).toBe(-3.6);
    // The next line starts a new piece, even at the same depth.
    addPiece(pieces, rect(100, 124, 30, 30), -3.6);
    expect(pieces).toHaveLength(3);
  });

  it('joins a run whose rect differs but whose underline lands at the same height', () => {
    const pieces: Piece[] = [];
    addPiece(pieces, rect(100, 100, 30), -4);
    // A taller rect (a deeper descent) whose drop puts the line at the same place.
    addPiece(pieces, rect(130, 98, 30, 22), -6);
    expect(pieces).toEqual([{ box: { left: 100, top: 98, right: 160, bottom: 118 }, drop: -4 }]);
  });

  it('intersects nested scroll boxes, and gives an empty box when they miss', () => {
    expect(intersectBoxes(box, { left: 150, top: 50, right: 300, bottom: 150 })).toEqual({ left: 150, top: 100, right: 300, bottom: 150 });
    const none = intersectBoxes(box, { left: 500, top: 500, right: 600, bottom: 600 });
    expect(none.right - none.left).toBe(0);
    expect(none.bottom - none.top).toBe(0);
  });
});

describe('probing for things that cover the field', () => {
  it('samples one point on a short word and up to three on a long one, on the visible part', () => {
    expect(samplePoints(rect(120, 120, 8), box)).toEqual([{ x: 124, y: 129 }]);
    expect(samplePoints(rect(120, 120, 30), box)).toHaveLength(2);
    const pts = samplePoints(rect(120, 120, 200), box);
    expect(pts).toHaveLength(3);
    for (const p of pts) expect(p.x).toBeGreaterThan(120);
    // Only the part inside the box is probed.
    for (const p of samplePoints(rect(350, 120, 200), box)) expect(p.x).toBeLessThan(400);
    expect(samplePoints(rect(500, 120, 20), box)).toEqual([]);
  });

  it('looks through our own UI and lets the first other element decide', () => {
    type El = { own?: boolean; field?: boolean; name: string };
    const own = (e: El) => !!e.own;
    const field = (e: El) => !!e.field;
    const host = { own: true, name: 'host' };
    const ta = { field: true, name: 'textarea' };
    const modal = { name: 'modal' };
    expect(pointVisible([host, ta], own, field)).toBe(true);
    expect(pointVisible([modal, ta], own, field)).toBe(false);
    expect(pointVisible([host, modal, ta], own, field)).toBe(false);
    expect(pointVisible([host], own, field)).toBe(false);
    expect(pointVisible([], own, field)).toBe(false);
  });

  it('draws only the stretches of a rect its probes see', () => {
    const r = rect(100, 120, 300);
    const pts = [{ x: 100, y: 129 }, { x: 200, y: 129 }, { x: 300, y: 129 }, { x: 400, y: 129 }];
    const span = (b: Box) => [b.left, b.right];
    expect(visibleParts(r, pts, [true, true, true, true]).map(span)).toEqual([[100, 400]]);
    // The right end under a dropdown: cut halfway between the last seen probe and the first hidden one.
    expect(visibleParts(r, pts, [true, true, false, false]).map(span)).toEqual([[100, 250]]);
    expect(visibleParts(r, pts, [false, true, true, true]).map(span)).toEqual([[150, 400]]);
    // Something across the middle splits it in two.
    expect(visibleParts(r, pts, [true, false, false, true]).map(span)).toEqual([[100, 150], [350, 400]]);
    expect(visibleParts(r, pts, [false, false, false, false])).toEqual([]);
    expect(visibleParts(r, [], [])).toEqual([]);
    // The full height is kept, so the underline stays at the foot of the line.
    expect(visibleParts(r, pts, [true, false, false, false])[0]).toMatchObject({ top: 120, bottom: 138 });
  });

  it('shows nothing for a field with no size or one the browser says is hidden', () => {
    expect(fieldDrawable({ width: 300, height: 100 }, true)).toBe(true);
    expect(fieldDrawable({ width: 300, height: 100 }, undefined)).toBe(true);
    expect(fieldDrawable({ width: 300, height: 100 }, false)).toBe(false);
    expect(fieldDrawable({ width: 0, height: 100 }, true)).toBe(false);
    expect(fieldDrawable({ width: 300, height: 0 }, true)).toBe(false);
  });
});

describe('placing the card at the word', () => {
  const vp = { w: 1000, h: 800 };
  const size = { w: 312, h: 120 };
  const place = placeAtWord;

  describe('choosing the side by the field', () => {
    const field: Box = { left: 100, top: 200, right: 600, bottom: 480 };
    const at = (top: number, f: Box | null = field) => place(rect(200, top, 60), size, vp, undefined, undefined, undefined, f ?? undefined);

    it('goes above a word on the first line when the page has room above, outside the text', () => {
      const p = at(202);
      expect(p.side).toBe('above');
      expect(p.top + size.h).toBeLessThanOrEqual(field.top);
    });

    it('goes below a word on the last line, outside the text', () => {
      const p = at(458);
      expect(p.side).toBe('below');
      expect(p.top).toBeGreaterThanOrEqual(field.bottom);
    });

    it('takes the side that covers less of the text in the middle', () => {
      expect(at(260).side).toBe('above'); // nearer the top
      expect(at(400).side).toBe('below'); // nearer the bottom
    });

    it('keeps below on a tie, and without a field', () => {
      expect(at(300, { left: 700, top: 200, right: 900, bottom: 480 }).side).toBe('below');
      expect(at(202, null).side).toBe('below');
    });

    it('uses the only side that fits, and the roomier one when neither does', () => {
      expect(at(10, { left: 100, top: 0, right: 600, bottom: 800 }).side).toBe('below');
      expect(at(700, { left: 100, top: 0, right: 600, bottom: 800 }).side).toBe('above');
      const tall = { w: 312, h: 700 };
      expect(place(rect(200, 300, 60), tall, vp, undefined, undefined, undefined, field).side).toBe('below');
    });

    it('counts only the part of the field inside the viewport', () => {
      // The field runs far past the viewport's bottom; only its visible part is covered.
      const f: Box = { left: 100, top: 300, right: 600, bottom: 5000 };
      expect(at(302, f).side).toBe('above');
    });
  });

  it('opens under the word, clear of it, left edge near the word', () => {
    const word = rect(200, 300, 60);
    const p = place(word, size, vp);
    expect(p.side).toBe('below');
    expect(p.top).toBeGreaterThan(word.bottom);
    expect(p.top).toBe(318 + 8);
    expect(p.left).toBe(190);
    expect(p.originX).toBeGreaterThan(0);
  });

  it('flips above when there is no room below, ending clear of the word', () => {
    const word = rect(200, 720, 60);
    const p = place(word, size, vp);
    expect(p.side).toBe('above');
    expect(p.top + size.h).toBeLessThan(word.top);
    expect(p.top).toBe(720 - 8 - 120);
  });

  it('stays below at the exact edge where it still fits, and flips one pixel past it', () => {
    const fits = rect(200, 800 - 8 - 120 - 8 - 18, 60);
    expect(place(fits, size, vp).side).toBe('below');
    expect(place({ ...fits, top: fits.top + 1, bottom: fits.bottom + 1 }, size, vp).side).toBe('above');
  });

  it('hangs from the last line of a word that wraps, and flips above its first line', () => {
    const first = rect(900, 300, 90);
    const last = rect(10, 322, 40);
    const below = place(first, size, vp, undefined, undefined, last);
    expect(below.side).toBe('below');
    expect(below.top).toBe(last.bottom + 8);
    expect(below.left).toBe(8);
    const low = place({ ...first, top: 690, bottom: 708 }, size, vp, undefined, undefined, { ...last, top: 712, bottom: 730 });
    expect(low.side).toBe('above');
    expect(low.top + size.h).toBeLessThan(690);
    expect(low.left).toBe(1000 - 312 - 8);
  });

  it('takes the roomier side when neither fits, and stays inside the viewport', () => {
    const tall = { w: 312, h: 400 };
    const nearTop = place(rect(200, 150, 60), tall, { w: 1000, h: 560 });
    expect(nearTop.side).toBe('below');
    expect(nearTop.top + tall.h).toBeLessThanOrEqual(560 - 8);
    const nearBottom = place(rect(200, 400, 60), tall, { w: 1000, h: 560 });
    expect(nearBottom.side).toBe('above');
    expect(nearBottom.top).toBeGreaterThanOrEqual(8);
  });

  it('clamps the left edge inside the viewport', () => {
    expect(place(rect(960, 300, 30), size, vp).left).toBe(1000 - 312 - 8);
    expect(place(rect(2, 300, 30), size, vp).left).toBe(8);
  });

  it('survives a viewport smaller than the card', () => {
    const p = place(rect(20, 30, 40), size, { w: 200, h: 100 });
    expect(p.left).toBe(8);
    expect(p.top).toBe(8);
    expect(p.originX).toBeGreaterThanOrEqual(0);
    expect(p.originX).toBeLessThanOrEqual(size.w);
  });
});

describe('where the buddy sits', () => {
  const tall = { left: 0, top: 0, right: 400, bottom: 200 };
  const line = { left: 0, top: 0, right: 300, bottom: 36 };
  const vp = { w: 1000, h: 800 };
  // A line of 16px text from `left` to `right`, its box `top`..`top + 20`.
  const text = (left: number, right: number, top: number) => ({ left, top, right, bottom: top + 20 });

  it('sits bottom-right inside a tall field', () => {
    expect(buddySpot(tall, 24)).toEqual({ left: 400 - 24 - 6, top: 200 - 24 - 6, kind: 'corner', short: false });
  });

  it('centres on the right edge of a single-line field', () => {
    expect(buddySpot(line, 22)).toEqual({ left: 300 - 22 - 4, top: 7, kind: 'corner', short: true });
  });

  it('hides in fields too small to hold it', () => {
    expect(buddySpot({ left: 0, top: 0, right: 50, bottom: 200 }, 24)).toBeNull();
    expect(buddySpot({ left: 0, top: 0, right: 300, bottom: 16 }, 24)).toBeNull();
  });

  it('stays in the corner while text keeps clear of it', () => {
    const ink = [text(8, 300, 8), text(8, 340, 170)];
    expect(buddySpot(tall, 24, { ink, pad: 13, viewport: vp })?.kind).toBe('corner');
  });

  it('moves to the top corner when the last line runs under it', () => {
    const ink = [text(8, 200, 8), text(8, 390, 170)];
    expect(buddySpot(tall, 24, { ink, pad: 13, viewport: vp })).toMatchObject({ kind: 'top', top: 6 });
  });

  it('moves before the next letter typed would reach it, not after', () => {
    // The last line ends 6px short of the buddy: with a letter's room kept, that is too close.
    const ink = [text(8, 400 - 30 - 6, 170)];
    expect(buddySpot(tall, 24, { ink, pad: 13, viewport: vp })?.kind).toBe('top');
  });

  it('steps outside the field when both of its corners have text', () => {
    const ink = [text(8, 392, 8), text(8, 392, 170)];
    const spot = buddySpot(tall, 24, { ink, pad: 13, viewport: vp, frame: { ...tall, right: 402 } });
    expect(spot).toMatchObject({ kind: 'outside', left: 402 + 6 });
  });

  it('takes a long single line as covering its end and steps out beside it', () => {
    expect(buddySpot(line, 22, { ink: [text(6, 296, 8)], pad: 13, viewport: vp })?.kind).toBe('outside');
  });

  it('counts no text past the field side, where it is scrolled away or would wrap', () => {
    // Text scrolled out past the right edge of an input, and the next letter typed at that edge.
    const ink = [text(6, 900, 8), text(296, 312, 8)];
    const frame = { ...line, right: 301 };
    expect(buddySpot(line, 22, { ink, pad: 13, viewport: vp, frame, prev: 'outside' })).toMatchObject({ kind: 'outside', left: 307 });
  });

  it('tucks onto the field edge when there is no room beside it', () => {
    const spot = buddySpot({ left: 600, top: 100, right: 990, bottom: 136 }, 22, { ink: [text(606, 986, 108)], pad: 13, viewport: vp });
    expect(spot?.kind).toBe('tucked');
    expect(spot!.top + 22).toBeLessThanOrEqual(100 + 22 * 0.25);
    const lower = { left: 0, top: 100, right: 300, bottom: 136 };
    const blocked = (_b: unknown, k: string) => k === 'outside';
    expect(buddySpot(lower, 22, { ink: [text(6, 296, 108)], pad: 13, viewport: vp, blocked })?.kind).toBe('tucked');
  });

  it('keeps off whatever the page rules out, and steps away when no spot is clear', () => {
    const ink = [text(8, 392, 8), text(8, 392, 170)];
    expect(buddySpot(tall, 24, { ink, pad: 13, viewport: vp, blocked: (_b, k) => k === 'outside' || k === 'tucked' })).toBeNull();
    expect(buddySpot(tall, 24, { viewport: vp, blocked: () => true })).toBeNull();
  });

  it('settles where it is rather than hopping back the moment there is room', () => {
    // The last line ends 34px short of the corner: clear for staying, too close to move back to.
    const ink = [text(8, 400 - 30 - 15, 170)];
    expect(buddySpot(tall, 24, { ink, pad: 13, viewport: vp, prev: 'corner' })?.kind).toBe('corner');
    expect(buddySpot(tall, 24, { ink, pad: 13, viewport: vp, prev: 'top' })?.kind).toBe('top');
    expect(buddySpot(tall, 24, { ink: [text(8, 300, 170)], pad: 13, viewport: vp, prev: 'top' })?.kind).toBe('corner');
  });

  it('keeps a letter or so clear, more for larger text', () => {
    expect(inkPad(12)).toBe(10);
    expect(inkPad(30)).toBe(24);
  });
});

it('keeps the count tag on the top corner clear, and the buddy where it was with or without it', async () => {
  const { buddySpot } = await import('../src/content/layout');
  const box = { left: 30, top: 25, right: 180, bottom: 70 };
  const vp = { w: 500, h: 500 };
  const bare = buddySpot(box, 24, { ink: [box], viewport: vp });
  const tagged = buddySpot(box, 24, { tagged: true, ink: [box], viewport: vp });
  expect(bare).toMatchObject({ kind: 'outside', left: box.right + 6 });
  expect(tagged).toEqual(bare);
  // A tag that would poke past the viewport's edge rules the spot out.
  expect(buddySpot(box, 24, { tagged: true, ink: [box], viewport: { w: box.right + 6 + 24 + 4, h: 500 } })?.kind).not.toBe('outside');
  expect(buddySpot(box, 24, { ink: [box], viewport: { w: box.right + 6 + 24 + 4, h: 500 } })?.kind).toBe('outside');
});
