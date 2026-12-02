import '../ui/tokens.css';
import '../ui/components.css';
import './base.css';
import { loadSettings } from '../core/storage';
import { applyBuddyPrefs } from '../ui/buddy/runner';
import { fontFaceCss } from '../ui/fonts';

/** Extension pages share fonts and styles; call once before rendering. */
export function bootPage() {
  const style = document.createElement('style');
  style.textContent = fontFaceCss((p) => '/' + p);
  document.head.append(style);

  // Every buddy on the page wears the colour the user picked, and follows a change made elsewhere.
  const dress = () => void loadSettings().then((s) => applyBuddyPrefs(document.documentElement, s.buddy));
  dress();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) dress();
  });
}
