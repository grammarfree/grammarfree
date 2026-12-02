// Pure helpers for the notes editor's files and File menu. No DOM, so tests can import them.

const TITLE_MAX = 100;

/** A note as a text file: its title, a blank line, then the body. Untitled notes are just the body. */
export function serializeNote(title, body) {
  const t = (title || '').trim();
  return t ? `${t}\n\n${body}` : body;
}

/** The reverse: a first line of title length followed by a blank line and more text is the title. */
export function parseNoteText(text) {
  const clean = String(text).replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  if (lines.length >= 3 && lines[0].trim() && lines[0].length <= TITLE_MAX && lines[1].trim() === '') {
    return { title: lines[0].trim(), body: lines.slice(2).join('\n') };
  }
  return { title: '', body: clean };
}

/** The first line of a note's text, for a name when it has no title. */
const firstLine = (body) => (body || '').trim().split('\n')[0].slice(0, 60);

/**
 * What a draft is called in lists and the File menu. `name` is display metadata only (the name of
 * the file it was opened from); it is never part of the saved text.
 */
export const labelOf = (n) => (n.title || '').trim() || (n.name || '').trim() || firstLine(n.body) || 'Untitled';

/** A safe file name for a note. */
export function fileNameFor(n, ext = '.txt') {
  const base = labelOf(n).replace(/[^\p{L}\p{N}\- _]+/gu, '').trim().slice(0, 60);
  return `${base || 'note'}${ext}`;
}

/** The drafts the File menu lists: newest first, not the open one, none empty. */
export function recentDrafts(notes, currentId, limit = 5) {
  return notes
    .filter((n) => n.id !== currentId && ((n.title || '').trim() || (n.body || '').trim()))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, limit);
}

/*
  Where the open draft's words are kept. `browser` covers every draft in this browser's storage:
  'saved', 'unsaved' (an autosave is due) or 'failed' (storage refused them). `file` is the file
  the draft was opened from or saved to: 'none', 'saved', or 'unsaved' when it lacks the latest edits.
*/
export const KEPT = Object.freeze({ browser: 'saved', file: 'none' });

/** The next state after an event: edit, stored, store-failed, file-saved, opened (a draft), file-opened. */
export function nextSave(state, event) {
  switch (event) {
    case 'edit': return { browser: 'unsaved', file: state.file === 'none' ? 'none' : 'unsaved' };
    case 'stored': return { ...state, browser: 'saved' };
    case 'store-failed': return { ...state, browser: 'failed' };
    case 'file-saved': return { ...state, file: 'saved' };
    case 'opened': return { browser: state.browser, file: 'none' };
    case 'file-opened': return { ...state, file: 'saved' };
    default: throw new Error(`notes: unknown save event ${event}`);
  }
}

/** Leaving now would lose words: this browser couldn't keep them, or the open file lacks them. */
export const wouldLose = (s) => s.browser !== 'saved' || s.file === 'unsaved';

/** The status line for a state, and its tone (pending, saved, attention, failed). */
export function describeSave(s, fileName = '') {
  if (s.browser === 'failed') {
    return s.file === 'saved'
      ? { text: `Saved to ${fileName}. This browser is blocking storage`, tone: 'attention' }
      : { text: 'Not saved. This browser is blocking storage, so use Save as', tone: 'failed' };
  }
  if (s.file === 'unsaved') return { text: `Unsaved changes to ${fileName}`, tone: 'attention' };
  if (s.file === 'saved') return { text: `Saved to ${fileName}`, tone: 'saved' };
  if (s.browser === 'unsaved') return { text: 'Unsaved changes', tone: 'pending' };
  return { text: 'Saved in browser', tone: 'saved' };
}

/** Whether shortcuts use ⌘ (Apple platforms) rather than Ctrl. */
export const usesCommand = (nav) => /mac|iphone|ipad|ipod/i.test(nav?.userAgentData?.platform || nav?.platform || '');

/** A shortcut as this platform writes it: ⇧⌘S on a Mac, Ctrl+Shift+S elsewhere. */
export const shortcut = (key, mac, shift = false) => (mac ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`);
