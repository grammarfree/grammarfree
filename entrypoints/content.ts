import { mountChecker } from '../src/content/checker';
import { adapterFor } from '../src/content/sites';
import { relayDevReload } from '../src/dev/reload';

export default defineContentScript({
  matches: ['https://*/*', 'http://*/*'],
  allFrames: true,
  main() {
    // Ad and tracking iframes (and a site's helper frames) have nothing to check.
    if (adapterFor()?.frame?.() === false) return;
    if (window !== window.top && (innerWidth < 80 || innerHeight < 24)) return;
    mountChecker();
    if (__GF_DEV_RELOAD__) relayDevReload();
  },
});
