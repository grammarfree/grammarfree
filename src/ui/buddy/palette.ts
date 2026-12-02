/*
  The colours a buddy can come in, like the pads in a stationery drawer. Each is
  a paper, the darker back of that paper (seen where the corner folds over) and
  a colour for its pencil cap. The ink is the same dark line on every one.
*/

import type { BuddyColor } from '../../core/types';

export type { BuddyColor };

export interface Paper {
  label: string;
  paper: string;
  back: string;
  blush: string;
  /** The other side of the paper: a contrast for folded models, so the two faces read apart as it folds. */
  flip: string;
}

export const PAPERS: Record<BuddyColor, Paper> = {
  lemon: { label: 'Lemon', paper: '#ffe15a', back: '#e2b931', blush: '#ff9b7a', flip: '#8cc8f2' },
  tangerine: { label: 'Tangerine', paper: '#ffbe5c', back: '#e59a32', blush: '#ff7f6b', flip: '#7cc3df' },
  coral: { label: 'Coral', paper: '#ffa08e', back: '#e57a68', blush: '#ff6f86', flip: '#86d4c4' },
  bubblegum: { label: 'Bubblegum', paper: '#ffa6d2', back: '#e47fb0', blush: '#ff6fa8', flip: '#ade6c4' },
  lilac: { label: 'Lilac', paper: '#c9b0ff', back: '#a58ae3', blush: '#ff8fbf', flip: '#ffe58a' },
  sky: { label: 'Sky', paper: '#94d4ff', back: '#6cb1e2', blush: '#ff97b5', flip: '#ffc890' },
  mint: { label: 'Mint', paper: '#97e6bb', back: '#6cc597', blush: '#ff9a8a', flip: '#ffb6c8' },
};

export const BUDDY_COLORS = Object.keys(PAPERS) as BuddyColor[];

export const isBuddyColor = (c: unknown): c is BuddyColor => typeof c === 'string' && Object.prototype.hasOwnProperty.call(PAPERS, c);

/** The custom properties that colour every buddy under an element. */
export function paperVars(color: BuddyColor): Record<string, string> {
  const p = PAPERS[color] ?? PAPERS.lemon;
  // The pad behind is a small mix of other colours, not a brick of one.
  const at = BUDDY_COLORS.indexOf(color);
  const pad = (n: number) => PAPERS[BUDDY_COLORS[(Math.max(at, 0) + n) % BUDDY_COLORS.length]!]!.paper;
  return { '--gf-sticky': p.paper, '--gf-sticky-back': p.back, '--gf-sticky-blush': p.blush, '--gf-sticky-flip': p.flip, '--gf-sticky-pad-a': pad(3), '--gf-sticky-pad-b': pad(5) };
}

/** Colour every buddy under `el` (a page's root, or the extension's host in a web page). */
export function applyPaper(el: HTMLElement, color: BuddyColor) {
  for (const [k, v] of Object.entries(paperVars(color))) el.style.setProperty(k, v);
}
