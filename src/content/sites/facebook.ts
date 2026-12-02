import { insertAtSelection, selectRange } from '../edit';
import { readEditable } from '../text';
import type { SiteAdapter } from './types';

const HOSTS = /(^|\.)(facebook|messenger)\.com$/;

/**
 * Facebook posts, comments and Messenger use Lexical. It keeps its own state and rewrites
 * the DOM from it, so an edit must arrive as an input event it handles itself.
 * execCommand fires beforeinput, which Lexical handles; when it declines, a text paste does the same job.
 */
export const facebook: SiteAdapter = {
  id: 'facebook',
  matches: ({ hostname }) => HOSTS.test(hostname),
  field(target) {
    const root = target.closest<HTMLElement>('[data-lexical-editor="true"], [role="textbox"][contenteditable="true"]');
    if (!root) return undefined;
    // The search bar and read-only boxes are not writing.
    if (root.closest('[role="search"], [role="searchbox"]') || root.getAttribute('aria-readonly') === 'true') return null;
    return root;
  },
  // Mentions, emoji and hashtag chips are decorators Lexical owns; their text is not the writer's prose.
  skip: (el) => el.getAttribute('data-lexical-decorator') === 'true' || el.hasAttribute('data-lexical-mention'),
  replace(el, start, end, text, model) {
    if (!model) return undefined;
    if (!selectRange(model, start, end, el)) return false;
    const before = el.innerHTML;
    const ok = insertAtSelection(text, true);
    if (el.innerHTML !== before) return ok;
    const current = readEditable(el, facebook.skip);
    if (current.text !== model.text || !selectRange(current, start, end, el)) return false;
    return pasteText(el, text);
  },
};

function pasteText(el: HTMLElement, text: string): boolean {
  const data = new DataTransfer();
  data.setData('text/plain', text);
  const ev = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
  return !el.dispatchEvent(ev); // prevented by the editor means it took the paste
}
