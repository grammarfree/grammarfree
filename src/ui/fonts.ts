const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

/**
 * @font-face rules for Atkinson Hyperlegible Next, the one bundled family. It is
 * namespaced so it never collides with a host page's fonts. In content scripts
 * these rules must live in the document (Chrome ignores @font-face inside shadow roots).
 */
export function fontFaceCss(url: (path: string) => string): string {
  const face = (subset: string, style: string, range: string) =>
    `@font-face { font-family: 'gf Atkinson'; font-style: ${style}; font-weight: 200 800; font-display: swap;
  src: url(${url(`fonts/atkinson-${subset}-${style}.woff2`)}) format('woff2-variations'); unicode-range: ${range}; }`;
  return [
    face('latin-ext', 'normal', LATIN_EXT),
    face('latin', 'normal', LATIN),
    face('latin-ext', 'italic', LATIN_EXT),
    face('latin', 'italic', LATIN),
  ].join('\n');
}

export function installFonts(doc: Document = document) {
  if (doc.getElementById('gf-fonts')) return;
  const style = doc.createElement('style');
  style.id = 'gf-fonts';
  style.textContent = fontFaceCss((p) => chrome.runtime.getURL(p));
  (doc.head ?? doc.documentElement).append(style);
}
