/* Small drawings for the setup guide. Each is decorative: the text beside it says what it shows. */

export function Check(props: { size?: number }) {
  const s = props.size ?? 12;
  return (
    <svg viewBox="0 0 12 12" width={s} height={s} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.6 6.3l2.2 2.2 4.6-4.9" />
    </svg>
  );
}

export function Puzzle() {
  return (
    <svg viewBox="0 0 22 22" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 7h4a2.2 2.2 0 1 1 4 0h4v4a2.2 2.2 0 1 1 0 4v4H3z" />
    </svg>
  );
}

export function Keys() {
  return (
    <svg viewBox="0 0 22 22" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
      <rect x="2" y="5" width="18" height="12" rx="2.5" />
      <path d="M6 9h.01M9.3 9h.01M12.7 9h.01M16 9h.01M7 13h8" />
    </svg>
  );
}

/** A flagged word with its card opened right under it, the fix first. */
export function FixCard() {
  return (
    <svg viewBox="0 0 40 28" width="40" height="28" fill="none" aria-hidden="true">
      <rect x="10" y="1.5" width="20" height="4" rx="2" fill="currentColor" opacity="0.35" />
      <path d="M10 8.6q1.25-1.6 2.5 0t2.5 0 2.5 0 2.5 0 2.5 0 2.5 0 2.5 0 2.5 0" stroke="var(--gf-correctness)" stroke-width="1.5" stroke-linecap="round" />
      <rect x="3.5" y="12.5" width="33" height="13" rx="3" fill="var(--gf-paper)" stroke="currentColor" stroke-width="1.3" />
      <rect x="7" y="16.5" width="13" height="5" rx="2.5" fill="currentColor" />
      <path d="M24 19h9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.6" />
    </svg>
  );
}

/** A clock turning back: History and Undo. */
export function HistoryGlyph() {
  return (
    <svg viewBox="0 0 22 22" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.6 11a6.6 6.6 0 1 0 1.9-4.65" />
      <path d="M4.2 3.6v3.6h3.6" />
      <path d="M11 7.4V11l2.6 1.7" />
    </svg>
  );
}
