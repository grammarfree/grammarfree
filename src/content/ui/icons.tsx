/*
  Small line icons for the in-page UI, drawn on a 16px grid with a slightly
  loose hand so they sit with the pencil marks. All decorative: the buttons
  that hold them carry the label.
*/
import type { ComponentChildren } from 'preact';

function Icon({ children, size = 16 }: { children: ComponentChildren; size?: number }) {
  return (
    <svg class="icon" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {children}
    </svg>
  );
}

export function CheckIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M3.4 8.6c1 .8 1.9 1.8 2.7 3 1.7-3.2 3.9-5.8 6.6-7.8" />
    </Icon>
  );
}

export function Close({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M4 4.2l8 7.7M12 4.1L4.1 12" />
    </Icon>
  );
}

export function ChevronIcon({ up, size = 15 }: { up?: boolean; size?: number }) {
  return (
    <Icon size={size}>
      <path d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} />
    </Icon>
  );
}

export function MoreIcon() {
  return (
    <Icon>
      <circle class="dot" cx="3.6" cy="8.2" r="1.25" />
      <circle class="dot" cx="8" cy="8" r="1.25" />
      <circle class="dot" cx="12.4" cy="8.1" r="1.25" />
    </Icon>
  );
}

/** Synonyms: two words trading places. */
export function SwapIcon() {
  return (
    <Icon>
      <path d="M2.6 5.6h8.6M9.1 3.3l2.2 2.3-2.2 2.2M13.4 10.6H4.8M6.9 8.3l-2.2 2.3 2.2 2.2" />
    </Icon>
  );
}

/** Improve: a small sparkle. */
export function SparkleIcon() {
  return (
    <Icon>
      <path d="M7.6 2.4c.4 2.7 1.4 3.9 4.6 4.6-3.2.6-4.2 1.8-4.6 4.6-.5-2.8-1.4-4-4.6-4.6 3.2-.7 4.1-1.9 4.6-4.6z" />
      <path d="M12.6 10.9c.1.9.5 1.3 1.4 1.5-.9.2-1.3.6-1.4 1.5-.2-.9-.6-1.3-1.5-1.5.9-.2 1.3-.6 1.5-1.5z" />
    </Icon>
  );
}

/** Shorten: a long line and a short one. */
export function ShortenIcon() {
  return (
    <Icon>
      <path d="M2.6 5.4c3.6-.3 7.2.2 10.8-.1M2.6 10.6c1.9-.2 3.8.1 5.6-.1" />
    </Icon>
  );
}

/** Simplify: a tangle smoothed into a line. */
export function SimplifyIcon() {
  return (
    <Icon>
      <path d="M2.4 8c1.2-3 2.6-3 3.4 0s2.2 3 3.2.2c.8-1.8 2.4-.4 4.6-.2" />
    </Icon>
  );
}

export function UndoIcon() {
  return (
    <Icon>
      <path d="M5.4 3.9L2.8 6.5l2.6 2.5M3 6.5h6.2c2.4 0 4 1.5 4 3.5s-1.6 3.4-4 3.4H6.6" />
    </Icon>
  );
}

/** A short scribble that draws itself while something is in progress. */
export function Scribble() {
  return (
    <svg class="scribble" viewBox="0 0 48 10" aria-hidden="true">
      <path pathLength={100} d="M2 6.5c4-3.6 7.4-3.4 9.6-.5 2.4 3 5.6 2.6 8.4-.6 2.8-3.2 6-3.1 8.4 0 2.4 3.1 5.7 2.7 8.6-.4 2.6-2.7 5.5-2.8 9 .4" />
    </svg>
  );
}
