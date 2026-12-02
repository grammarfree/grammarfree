import { activeOn } from './storage';
import type { Settings } from './types';

/** Neutral grey: the button should read as "resting", not as an alert. */
export const BADGE_COLOR = '#6c6e78';
export const BADGE_TEXT_COLOR = '#ffffff';

export type ButtonState = { on: boolean; title: string; badge: string };

type Scope = Pick<Settings, 'enabled' | 'pausedUntil' | 'disabledSites' | 'sitePauses'>;

/**
 * What the toolbar button says about one page (or, with an empty host, about the
 * browser as a whole): its title and a badge. The badge is empty while
 * grammarfree is on. "||" means paused, everywhere or on this site, for a while
 * or until resumed; "off" means the user switched this site off.
 */
export function buttonState(s: Scope, host: string, now = Date.now()): ButtonState {
  if (activeOn(s, host, now)) return { on: true, title: 'grammarfree', badge: '' };
  const everywhere = !s.enabled || (s.pausedUntil ?? 0) > now;
  if (everywhere) return { on: false, title: 'grammarfree is paused', badge: '||' };
  if (host !== '' && s.disabledSites.includes(host)) return { on: false, title: `grammarfree is off on ${host}`, badge: 'off' };
  return { on: false, title: `grammarfree is paused on ${host}`, badge: '||' };
}
