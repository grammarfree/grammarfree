import type { SiteAdapter } from './types';

/** Boxes in Gmail that hold addresses, search terms or a subject, not prose. */
const NOT_PROSE = '[name="to"], [name="cc"], [name="bcc"], [name="q"], [role="combobox"], [role="search"], [role="searchbox"]';

/** Gmail's quoted history, the "On … wrote:" line, the trimmed-content toggle and signatures. */
const QUOTED = ['gmail_quote', 'gmail_attr', 'gmail_extra', 'gmail_signature', 'gmail_signature_prefix', 'adL', 'ajR', 'yj6qo'];

/** Gmail compose: a contenteditable "Message Body" with the quoted thread and signature inside it. */
export const gmail: SiteAdapter = {
  id: 'gmail',
  matches: ({ hostname }) => hostname === 'mail.google.com',
  field(target) {
    const label = target.getAttribute('aria-label') ?? '';
    if (target.closest(NOT_PROSE)) return null;
    if (target.getAttribute('name') === 'subjectbox' || /^(to|cc|bcc|search)\b/i.test(label)) return null;
    if (target.getAttribute('aria-readonly') === 'true') return null;
    if (target.getAttribute('g_editable') === 'true' || target.getAttribute('role') === 'textbox') {
      return target.isContentEditable ? target : undefined;
    }
    return undefined;
  },
  skip: (el) => QUOTED.some((c) => el.classList.contains(c)) || el.hasAttribute('data-smartmail'),
  frame: () => window === window.top || !!document.querySelector('[contenteditable="true"]'),
};
