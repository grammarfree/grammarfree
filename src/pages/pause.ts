import { useEffect, useState } from 'preact/hooks';

/** "until 3:40 pm", "until tomorrow" or "until Mon 9:00 am", for a pause's end. */
export function untilLabel(end: number, now = Date.now()): string {
  const d = new Date(end);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date(now);
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  if (d.toDateString() === today.toDateString()) return `until ${time}`;
  // A pause "until tomorrow" ends at the next midnight exactly.
  if (end === midnight.getTime()) return 'until tomorrow';
  return `until ${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/** The time now, refreshed every `ms`, so pauses that end drop off a page left open. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
