// Test builds only: `pnpm build:test` writes them to .output/chrome-mv3-test. A page on a
// local test host can ask grammarfree to reload itself, so an agent can load a fresh build
// without opening chrome://extensions:
//   window.postMessage({ source: 'grammarfree-dev', type: 'reload' }, '*')
// then reload the page once the extension is back. Store builds compile __GF_DEV_RELOAD__
// to false, and the bundler drops this module.

const SOURCE = 'grammarfree-dev';
const MESSAGE = 'gf:dev-reload';

/** Local test hosts only: localhost, 127.0.0.1 and Portless names such as gf-beta.local. */
export function isTestHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local');
}

function testUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return isTestHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Content script: pass a reload request from the test page to the worker. */
export function relayDevReload(): void {
  if (window !== window.top || !isTestHost(location.hostname)) return;
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data: unknown = event.data;
    if (!data || typeof data !== 'object') return;
    const { source, type } = data as { source?: unknown; type?: unknown };
    if (source !== SOURCE || type !== 'reload') return;
    chrome.runtime.sendMessage({ type: MESSAGE }).catch(() => {});
  });
}

/** Worker: reload the extension when a content script on a test host asks. */
export function listenForDevReload(): void {
  chrome.runtime.onMessage.addListener((req: unknown, sender) => {
    if (!req || typeof req !== 'object' || (req as { type?: unknown }).type !== MESSAGE) return false;
    if (sender.id !== chrome.runtime.id || !sender.tab || !testUrl(sender.url)) return false;
    // Let the message channel close before the worker goes away.
    setTimeout(() => chrome.runtime.reload(), 50);
    return false;
  });
}
