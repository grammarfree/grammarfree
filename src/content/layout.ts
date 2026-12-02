const MAX_BADGE_WIDTH = 30;
export function issueBadgeWidth(count: number) {
  if (count > 99) return MAX_BADGE_WIDTH;
  if (count > 9) return 24;
  return count > 0 ? 18 : 0;
}

/*
  Pure geometry for the in-page UI: which parts of an underline are visible,
  where to probe for things covering the field, and where floating surfaces go.
  No DOM access here, so all of it can be unit-tested.
*/

export type Box = { left: number; top: number; right: number; bottom: number };
export type Point = { x: number; y: number };

/** Rects probed closely for covering elements per pass; later ones get one probe each. */
export const MAX_PROBED_RECTS = 48;
/** Probe points per pass at most; rects past it are drawn unprobed. */
export const MAX_PROBES = 240;
/** Rects measured per pass at most, so a very long field stays cheap. */
export const MAX_RECTS = 400;

/** Whether any of `r` is inside `box`. A sliver of a line (under 1px) does not count. */
export const intersects = (r: Box, box: Box) =>
  r.bottom > box.top + 1 && r.top < box.bottom - 1 && r.right > box.left && r.left < box.right;

/** The part of `r` inside `box`, or null when they do not meet. */
export function clipRect(r: Box, box: Box): Box | null {
  const left = Math.max(r.left, box.left);
  const top = Math.max(r.top, box.top);
  const right = Math.min(r.right, box.right);
  const bottom = Math.min(r.bottom, box.bottom);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

/** How tall an underline is drawn: the height of the stroke tiles in tokens.css. */
export const UNDERLINE_HEIGHT = 7;
/** How far a hovered underline grows past its box at the top and bottom (its scale in content.css). */
const UNDERLINE_GROW = 1;
/** Where an underline starts when its font could not be measured: about right for most text. */
export const UNDERLINE_DROP = -4;

/**
 * Where a word's underline starts, measured from the foot of its text rect.
 * Text rects reach down by the font's descent, which differs a lot between
 * fonts, so the line is placed from the baseline instead: centred just under
 * it (4px, or more for large text), clear of the letters but not adrift.
 */
export function underlineDrop(descent: number, fontSize: number): number {
  return -descent + Math.max(4, fontSize * 0.22) - UNDERLINE_HEIGHT / 2;
}

/** One line's piece of an underline: the text rect it sits under and where it starts from that rect's foot. */
export type Piece = { box: Box; drop: number };

/**
 * Add a formatted run's rect to a span's pieces. A run whose underline continues
 * the last piece's, end to end at the same height, joins it, so a mistake that
 * crosses a bold word or a link keeps one unbroken stroke; a run in another size
 * gets its own piece at its own depth.
 */
export function addPiece(pieces: Piece[], box: Box, drop: number): void {
  const last = pieces[pieces.length - 1];
  const touches = last && (Math.abs(box.left - last.box.right) < 1 || Math.abs(last.box.left - box.right) < 1);
  if (last && touches && Math.abs(last.box.bottom + last.drop - (box.bottom + drop)) < 0.5) {
    last.box = {
      left: Math.min(last.box.left, box.left),
      top: Math.min(last.box.top, box.top),
      right: Math.max(last.box.right, box.right),
      bottom: last.box.bottom,
    };
    return;
  }
  pieces.push({ box, drop });
}

/**
 * The part of a word's rect to draw inside an inner scroller, cut at its sides
 * and top. A word whose underline (starting `drop` from its foot) would reach
 * past the scroller's top or bottom edge is dropped, since the field's own clip
 * would not stop it there.
 */
export function cutToScroller(r: Box, clip: Box, drop = UNDERLINE_DROP): Box | null {
  const under = r.bottom + drop;
  if (under - UNDERLINE_GROW < clip.top || under + UNDERLINE_HEIGHT + UNDERLINE_GROW > clip.bottom) return null;
  const left = Math.max(r.left, clip.left);
  const right = Math.min(r.right, clip.right);
  return right - left > 0.5 ? { left, top: Math.max(r.top, clip.top), right, bottom: r.bottom } : null;
}

/** Intersection of two boxes; an empty box (zero size) when they do not meet. */
export function intersectBoxes(a: Box, b: Box): Box {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.max(left, Math.min(a.right, b.right));
  const bottom = Math.max(top, Math.min(a.bottom, b.bottom));
  return { left, top, right, bottom };
}

/**
 * Points to test for covering elements along a rect: across the visible part of
 * the word, a pixel in from each end, on its middle line, about 60px apart.
 * Narrow words get one.
 */
export function samplePoints(r: Box, box: Box, max = 3): Point[] {
  const c = clipRect(r, box);
  if (!c) return [];
  const y = (c.top + c.bottom) / 2;
  const w = c.right - c.left;
  if (w < 12 || max <= 1) return [{ x: (c.left + c.right) / 2, y }];
  const n = Math.min(max, Math.max(2, Math.ceil(w / 60)));
  const inset = Math.min(2, w / 4);
  const from = c.left + inset;
  const span = w - inset * 2;
  return Array.from({ length: n }, (_, i) => ({ x: from + (span * i) / (n - 1), y }));
}

/**
 * Whether the field shows at a point, given the elements stacked there (topmost
 * first). Our own UI is transparent; the first other element decides.
 */
export function pointVisible<T>(stack: readonly T[], isOwn: (t: T) => boolean, isField: (t: T) => boolean): boolean {
  for (const t of stack) {
    if (isOwn(t)) continue;
    return isField(t);
  }
  return false;
}

/**
 * The stretches of `r` to draw, given which of its sample `points` show the field.
 * Each point stands for the part of the rect nearest to it, so a word half under
 * a dropdown keeps only its uncovered half. No points means nothing to draw.
 */
export function visibleParts(r: Box, points: readonly Point[], seen: readonly boolean[]): Box[] {
  const parts: Box[] = [];
  let from: number | null = null;
  points.forEach((p, i) => {
    if (!seen[i]) return;
    from ??= i === 0 ? r.left : (points[i - 1]!.x + p.x) / 2;
    if (i < points.length - 1 && seen[i + 1]) return;
    const right = i === points.length - 1 ? r.right : (p.x + points[i + 1]!.x) / 2;
    parts.push({ left: from, top: r.top, right, bottom: r.bottom });
    from = null;
  });
  return parts;
}

/** Whether a field can carry marks at all: it has size and the browser says it is visible. */
export function fieldDrawable(size: { width: number; height: number }, visible: boolean | undefined): boolean {
  return size.width > 0 && size.height > 0 && visible !== false;
}

export type Placement = {
  left: number;
  top: number;
  side: 'below' | 'above';
  /** transform-origin inside the surface, so it grows out of the word. */
  originX: number;
};

/**
 * Place a surface of `size` against a word, never over the word's own lines.
 * It goes under the word's last line, or above its first line when there is no
 * room below (a mark that wraps keeps its whole body clear either way). When
 * neither side fits it takes the roomier one and stays inside the viewport. The
 * left edge lines up with the line it hangs from, clamped to the viewport.
 * `last` defaults to `first` for a word on one line. When both sides fit and the
 * field's text box (`field`, clipped to the viewport here) is given, the side that
 * covers less of that box wins, so a word near the top of a tall field gets its
 * card above the text; a tie keeps it below.
 */
export function placeAtWord(
  first: Box,
  size: { w: number; h: number },
  viewport: { w: number; h: number },
  gap = 8,
  margin = 8,
  last: Box = first,
  field?: Box,
): Placement {
  const maxLeft = Math.max(margin, viewport.w - size.w - margin);
  const maxTop = Math.max(margin, viewport.h - size.h - margin);
  const lineLeft = (l: Box) => Math.min(Math.max(margin, l.left - 10), maxLeft);
  // Area of the field's visible text box a card on this side would cover.
  const coverage = (f: Box, at: Placement['side']) => {
    const l = lineLeft(at === 'below' ? last : first);
    const top = at === 'below' ? last.bottom + gap : first.top - gap - size.h;
    const seen = intersectBoxes(f, { left: 0, top: 0, right: viewport.w, bottom: viewport.h });
    const o = intersectBoxes({ left: l, top, right: l + size.w, bottom: top + size.h }, seen);
    return (o.right - o.left) * (o.bottom - o.top);
  };
  const below = last.bottom + gap;
  const above = first.top - gap - size.h;
  const fitsBelow = below <= maxTop;
  const fitsAbove = above >= margin;
  const roomBelow = viewport.h - margin - below;
  const roomAbove = first.top - gap - margin;
  let side: Placement['side'];
  if (fitsBelow && fitsAbove) side = field && coverage(field, 'above') < coverage(field, 'below') ? 'above' : 'below';
  else side = fitsBelow || (!fitsAbove && roomBelow >= roomAbove) ? 'below' : 'above';
  const line = side === 'below' ? last : first;
  const left = Math.min(Math.max(margin, line.left - 10), maxLeft);
  const top = Math.min(Math.max(margin, side === 'below' ? below : above), maxTop);
  const wordMid = Math.min(line.right, line.left + 24);
  const originX = Math.min(Math.max(0, wordMid - left), size.w);
  return { left, top, side, originX };
}

/** Where the buddy can sit: in the field's corner, its top corner, just outside it, or tucked on its edge. */
export type BuddyKind = 'corner' | 'top' | 'outside' | 'tucked';
export type BuddySpot = { left: number; top: number; kind: BuddyKind; short: boolean };

/** How far past the last letter of a line the buddy keeps clear: room for the next letter or two typed. */
export const inkPad = (fontSize: number) => Math.max(10, fontSize * 0.8);
/** How much further a spot must be clear to move back to it, so the buddy does not hop to and fro. */
const SETTLE = 8;

export interface SpotOptions {
  /** Space occupied by the count immediately to the left of the paper. */
  badgeWidth?: number;
  /** Rects of the field's text near its right edge, and the caret's lookahead. */
  ink?: readonly Box[];
  /** Clearance kept to the right of text (`inkPad`), and a little less above and below. */
  pad?: number;
  /** Where it sits now: staying needs less room than moving back. */
  prev?: BuddyKind | null;
  /** The field's border box, which spots outside it keep clear of. Defaults to `box`. */
  frame?: Box;
  viewport?: { w: number; h: number };
  /** Whether something on the page (a covering element, a neighbour) rules a spot out. */
  blocked?: (spot: Box, kind: BuddyKind) => boolean;
}

/**
 * How much of a spot's box the padded ink covers, in square pixels. Text grows
 * to the right as it is typed, so that is where the padding goes; line boxes
 * already reach above and below the letters, so they get only a little. Nothing
 * reaches past the field's sides: text there is scrolled out of sight, and what
 * is typed at the edge wraps or scrolls the line rather than spilling out.
 */
function inked(spot: Box, ink: readonly Box[], pad: number, box: Box): number {
  let area = 0;
  const v = 2;
  for (const r of ink) {
    const w = Math.min(spot.right, box.right, r.right + pad) - Math.max(spot.left, box.left, r.left - v);
    const h = Math.min(spot.bottom, r.bottom + v) - Math.max(spot.top, r.top - v);
    if (w > 0 && h > 0) area += w * h;
  }
  return area;
}

/**
 * Where the buddy sits by a field, never on its text. It prefers the field's
 * bottom-right corner (or the right end of a single line), then the top-right
 * corner of a tall field, then just outside the field's right edge, then tucked
 * onto its bottom (or top) edge. A spot is clear when no line of text, padded to
 * the right by `pad` for what is being typed, reaches into it; the spot it holds
 * now needs a little less room than the others, so it settles. Null when none is
 * clear or the field is too small to carry it: it steps away rather than cover a word.
 */
export function buddySpot(box: Box, size: number, opts: SpotOptions = {}): BuddySpot | null {
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  if (w < 60 || h < size - 4) return null;
  const { ink = [], pad = 10, prev = null, frame = box, viewport, blocked } = opts;
  const badgeWidth = opts.badgeWidth ?? 0;
  const outsideBadgeWidth = badgeWidth ? MAX_BADGE_WIDTH : 0;
  const short = h < 48;
  const inset = short ? 4 : 6;
  const mid = box.top + (h - size) / 2;
  const right = box.right - size - inset;
  const spots: [BuddyKind, number, number][] = short
    ? [
        ['corner', right, mid],
        ['outside', frame.right + 6 + outsideBadgeWidth, mid],
        ['tucked', right, frame.top - size * 0.75],
      ]
    : [
        ['corner', right, box.bottom - size - inset],
        ...(h >= size * 2 + inset * 3 ? [['top', right, box.top + inset] as [BuddyKind, number, number]] : []),
        ['outside', frame.right + 6 + outsideBadgeWidth, box.bottom - size],
        ['tucked', right, frame.bottom - size * 0.25],
      ];
  for (const [kind, left, top] of spots) {
    const width = kind === 'outside' ? outsideBadgeWidth : badgeWidth;
    const b = { left: left - width, top, right: left + size, bottom: top + size };
    if (viewport && (b.left < 2 || b.top < 2 || b.right > viewport.w - 2 || b.bottom > viewport.h - 2)) continue;
    if (inked(b, ink, kind === prev ? pad : pad + SETTLE, box)) continue;
    if (blocked?.(b, kind)) continue;
    return { left, top, kind, short };
  }
  return null;
}
