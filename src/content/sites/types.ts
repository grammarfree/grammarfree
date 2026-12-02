import type { TextModel } from '../text';

/**
 * A site-specific way to read and edit one family of complex editors. Every hook is
 * optional: what an adapter leaves out falls back to the generic contenteditable path.
 */
export interface SiteAdapter {
  id: string;
  /** Whether this adapter handles the page. */
  matches(loc: { hostname: string; pathname: string }): boolean;
  /** The checkable field for a focused element, or null to leave it alone; undefined defers to the generic rules. */
  field?(target: HTMLElement): HTMLElement | null | undefined;
  /** Parts of the field that are not the user's writing (quoted replies, signatures). */
  skip?(el: Element): boolean;
  /** Replace [start, end) of the field's text. undefined defers to the generic path. */
  replace?(el: HTMLElement, start: number, end: number, text: string, model: TextModel | null): boolean | undefined;
  /** Own reader for editors whose text is not in text nodes. */
  read?(el: HTMLElement): TextModel | null;
  /** Whether a frame is worth running in at all. */
  frame?(): boolean;
}
