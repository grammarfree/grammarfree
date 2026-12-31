import { mountChecker } from '../src/content/checker';
import { adapterFor } from '../src/content/sites';
import { relayDevReload } from '../src/dev/reload';

export default defineContentScript({
  matches: ['https://*/*', 'http://*/*'],
  allFrames: true,
  main() {
    // Ad and tracking iframes (and a site's helper frames) have nothing to check.
    if (adapterFor()?.frame?.() === false) return;
    const tiny = () => window !== window.top && (innerWidth < 80 || innerHeight < 24);
    const mount = () => {
      if (tiny()) return;
      removeEventListener('resize', mount);
      mountChecker();
      if (__GF_DEV_RELOAD__) relayDevReload();
    };
    // An editor's frame often starts empty and grows once it has loaded.
    addEventListener('resize', mount);
    mount();
  },
});
