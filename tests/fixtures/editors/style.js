/** Adds an editor's own stylesheet to the page. */
export function addStyle(css) {
  document.head.appendChild(document.createElement('style')).textContent = css;
}
