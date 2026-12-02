import type { TextModel } from '../text';
import type { SiteAdapter } from './types';

/**
 * Google Docs draws the page on a canvas; no text node holds the words. What exists:
 *  - the tile SVGs carry each line's text as an aria-label (used for reading),
 *  - a hidden same-origin iframe (.docs-texteventtarget-iframe) receives keyboard input.
 * Reading goes through the labels. Replacing text is disabled until a verified edit path is available. Underlines cannot be drawn on a canvas,
 * so a Docs document gets the panel and cards but no marks; this part is best-effort and
 * has not been tried against the live editor in this change.
 */
const IFRAME = '.docs-texteventtarget-iframe';

const paragraphs = (root: HTMLElement): string[] => {
  const out: string[] = [];
  for (const g of root.querySelectorAll<SVGElement>('.kix-canvas-tile-content [role="paragraph"], .kix-canvas-tile-content g[aria-label]')) {
    const label = g.getAttribute('aria-label');
    if (label) out.push(label);
  }
  return out;
};

export const docs: SiteAdapter = {
  id: 'docs',
  matches: ({ hostname, pathname }) => hostname === 'docs.google.com' && pathname.startsWith('/document/'),
  frame: () => window === window.top,
  field(target) {
    if (target.matches(IFRAME)) return document.querySelector<HTMLElement>('.kix-appview-editor') ?? undefined;
    if (target.matches('.kix-appview-editor')) return target;
    if (target.closest('.kix-canvas-tile-content') && !target.closest('input, textarea, [role="textbox"], [contenteditable]')) {
      return target.closest<HTMLElement>('.kix-appview-editor') ?? undefined;
    }
    return undefined;
  },
  read(el): TextModel | null {
    if (!el.matches('.kix-appview-editor')) return null;
    const text = paragraphs(el).join('\n');
    return { text, nodes: [], starts: [] };
  },
  // Synthetic keyboard events are not trusted by Docs, and its hidden input is
  // not a reliable source of the current selection. Never risk replacing text
  // until an edit path can verify the selected range in the live editor.
  replace(el) {
    return !el || el.matches('.kix-appview-editor') ? false : undefined;
  },
};
