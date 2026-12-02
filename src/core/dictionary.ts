import { withWord } from './storage';

/*
  Personal dictionary files. Export is plain text, one word per line, so it opens
  anywhere. Import takes that, a JSON list of words, or grammarfree's own export
  object, and merges into the words already there.
*/

export const WORD_MAX = 64;
export const DICTIONARY_MAX = 5000;

export function exportWords(words: string[]): string {
  return [...words].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).join('\n') + '\n';
}

export type WordImport = { ok: true; words: string[]; added: number; skipped: number } | { ok: false; error: string };

/** The words in a file, merged into `existing` without case-insensitive repeats. */
export function importWords(text: string, existing: string[]): WordImport {
  let raw: unknown[];
  const t = text.trim();
  if (!t) return { ok: false, error: 'The file is empty.' };
  if (t.startsWith('[') || t.startsWith('{')) {
    let data: unknown;
    try {
      data = JSON.parse(t);
    } catch {
      return { ok: false, error: "This file looks like JSON but can't be read. Check for a missing comma or quote." };
    }
    const list = Array.isArray(data) ? data : (data as { words?: unknown })?.words;
    if (!Array.isArray(list)) return { ok: false, error: 'Expected a list of words, like ["grammarfree", "Kubernetes"].' };
    raw = list;
  } else {
    raw = t.split(/\r?\n/);
  }
  let words = existing;
  let skipped = 0;
  for (const item of raw) {
    const w = typeof item === 'string' ? item.trim() : '';
    if (!w || w.length > WORD_MAX || /\s{2,}|[\t\n]/.test(w)) {
      if (w || typeof item !== 'string') skipped++;
      continue;
    }
    words = withWord(words, w);
  }
  const added = words.length - existing.length;
  if (words.length > DICTIONARY_MAX) {
    return { ok: false, error: `That would make ${words.length} words; the dictionary holds up to ${DICTIONARY_MAX}.` };
  }
  return { ok: true, words, added, skipped };
}
