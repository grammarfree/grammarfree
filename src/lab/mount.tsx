/*
  Starts the buddy lab. The shared tokens, controls and the lab's own styles
  ride in the script, so the same bundle works in the extension (a bare page,
  which also needs the font and page styles) and on the site (inside the site's
  header and footer, styled by site.css).
*/

import { render } from 'preact';
import tokens from '../ui/tokens.css?inline';
import components from '../ui/components.css?inline';
import base from '../pages/base.css?inline';
import { fontFaceCss } from '../ui/fonts';
import { BuddyLab } from './BuddyLab';
import lab from './lab.css?inline';

/**
 * `fonts` is where the page finds fonts/ ('/' in the extension). Pass null on a
 * page that brings its own fonts and page styles, as the site does with site.css.
 */
export function mountLab(root: HTMLElement, fonts: string | null) {
  const style = document.createElement('style');
  const page = fonts === null ? [] : [fontFaceCss((p) => fonts + p), base];
  style.textContent = [...page, tokens, components, lab].join('\n');
  document.head.append(style);
  render(<BuddyLab />, root);
}
