/*
  Dismissed suggestions, remembered across reloads without keeping any writing:
  each is stored as a one-way fingerprint (HMAC-SHA-256 under a random salt made
  on this install) of the site, the suggestion and the sentence it sat in. Only
  the worker reads or writes the list, in chrome.storage.local, never sync.
*/

/** What names one dismissal: the suggestion's `dismissKey` and its sentence. */
export interface Mark {
  key: string;
  sentence: string;
}

/** Fingerprints kept; the oldest drop off. */
export const DISMISSALS_MAX = 2000;

interface Stored {
  salt: string;
  prints: string[];
}

const hex = (bytes: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');

async function read(): Promise<Stored | null> {
  const { dismissals } = await chrome.storage.local.get('dismissals');
  const d = dismissals as Partial<Stored> | undefined;
  return d && typeof d.salt === 'string' && Array.isArray(d.prints) ? { salt: d.salt, prints: d.prints } : null;
}

async function fingerprints(salt: string, host: string, marks: Mark[]): Promise<string[]> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Promise.all(
    marks.map(async (m) => {
      // A full stop typed after the dismissal, or re-wrapped lines, is still the same text.
      const sentence = m.sentence.replace(/\s+/g, ' ').trim().replace(/ ?[.!?]+$/, '');
      const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify([host, m.key, sentence])));
      return hex(digest.slice(0, 16));
    }),
  );
}

/** Which of `marks` were dismissed on `host`. */
export async function recall(host: string, marks: Mark[]): Promise<boolean[]> {
  const stored = host ? await read() : null;
  if (!stored?.prints.length) return marks.map(() => false);
  const kept = new Set(stored.prints);
  return (await fingerprints(stored.salt, host, marks)).map((p) => kept.has(p));
}

function change(host: string, marks: Mark[], apply: (prints: string[], these: string[]) => string[]): Promise<void> {
  const write = async () => {
    if (!host || !marks.length) return;
    const stored = (await read()) ?? { salt: hex(crypto.getRandomValues(new Uint8Array(32))), prints: [] };
    const prints = apply(stored.prints, [...new Set(await fingerprints(stored.salt, host, marks))]);
    await chrome.storage.local.set({ dismissals: { salt: stored.salt, prints } });
  };
  return globalThis.navigator?.locks ? navigator.locks.request('grammarfree:dismissals', write) : write();
}

const without = (prints: string[], these: string[]) => prints.filter((p) => !these.includes(p));

export const remember = (host: string, marks: Mark[]) =>
  change(host, marks, (prints, these) => [...without(prints, these), ...these].slice(-DISMISSALS_MAX));

export const forget = (host: string, marks: Mark[]) => change(host, marks, without);
