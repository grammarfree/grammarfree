import { describe, expect, it } from 'vitest';
// @ts-expect-error plain browser module with no type declarations
import * as fmt from '../site/notes-format.js';

describe('notes files', () => {
  it('writes a title and body as a text file and reads it back', () => {
    const text = fmt.serializeNote('Trip plan', 'Pack light.\nBring a charger.');
    expect(text).toBe('Trip plan\n\nPack light.\nBring a charger.');
    expect(fmt.parseNoteText(text)).toEqual({ title: 'Trip plan', body: 'Pack light.\nBring a charger.' });
  });
  it('leaves an untitled note as just its body', () => {
    expect(fmt.serializeNote('  ', 'hello')).toBe('hello');
  });
  it('keeps a file that is only paragraphs as body text', () => {
    const long = 'A'.repeat(150);
    expect(fmt.parseNoteText(`${long}\n\nsecond`)).toEqual({ title: '', body: `${long}\n\nsecond` });
    expect(fmt.parseNoteText('one line')).toEqual({ title: '', body: 'one line' });
    expect(fmt.parseNoteText('title only\n\n')).toEqual({ title: 'title only', body: '' });
  });
  it('reads Windows line endings', () => {
    expect(fmt.parseNoteText('Title\r\n\r\nBody\r\nmore')).toEqual({ title: 'Title', body: 'Body\nmore' });
  });
  it('names files and drafts', () => {
    expect(fmt.labelOf({ title: '', body: '\n  First line here\nnext' })).toBe('First line here');
    expect(fmt.labelOf({ title: ' ', body: '' })).toBe('Untitled');
    // The opened file's name labels an untitled draft but is never saved content.
    expect(fmt.labelOf({ title: '', name: 'draft', body: 'Hello there' })).toBe('draft');
    expect(fmt.labelOf({ title: 'Mine', name: 'draft', body: 'x' })).toBe('Mine');
    expect(fmt.serializeNote('', 'Hello there')).toBe('Hello there');
    expect(fmt.fileNameFor({ title: 'Q3: plan/ideas?', body: '' })).toBe('Q3 planideas.txt');
    expect(fmt.fileNameFor({ title: '???', body: '' }, '.md')).toBe('note.md');
  });
  it('lists recent drafts newest first, without the open or empty ones', () => {
    const notes = [
      { id: 'a', title: 'A', body: '', updated: 1 },
      { id: 'b', title: 'B', body: '', updated: 3 },
      { id: 'c', title: '', body: '', updated: 4 },
      { id: 'd', title: '', body: 'text', updated: 2 },
      { id: 'e', title: 'E', body: '', updated: 5 },
    ];
    expect(fmt.recentDrafts(notes, 'e').map((n: { id: string }) => n.id)).toEqual(['b', 'd', 'a']);
    expect(fmt.recentDrafts(notes, null, 2).map((n: { id: string }) => n.id)).toEqual(['e', 'b']);
  });
});

describe('where a draft is kept', () => {
  const play = (...events: string[]) => events.reduce((s, e) => fmt.nextSave(s, e), fmt.KEPT);

  it('keeps an edit marked unsaved until the browser stores it', () => {
    expect(play('edit')).toEqual({ browser: 'unsaved', file: 'none' });
    expect(fmt.wouldLose(play('edit'))).toBe(true);
    expect(play('edit', 'stored')).toEqual(fmt.KEPT);
    expect(fmt.wouldLose(play('edit', 'stored'))).toBe(false);
  });
  it('never treats a failed browser save as saved', () => {
    const failed = play('edit', 'store-failed');
    expect(failed.browser).toBe('failed');
    expect(fmt.wouldLose(failed)).toBe(true);
    expect(fmt.describeSave(failed)).toEqual({ text: 'Not saved. This browser is blocking storage, so use Save as', tone: 'failed' });
    // A later edit that also fails to store stays unsaved.
    expect(fmt.wouldLose(play('edit', 'store-failed', 'edit', 'store-failed'))).toBe(true);
  });
  it('tracks the open file apart from the browser', () => {
    const inFile = play('file-opened', 'edit', 'stored');
    expect(inFile).toEqual({ browser: 'saved', file: 'unsaved' });
    expect(fmt.wouldLose(inFile)).toBe(true);
    expect(fmt.describeSave(inFile, 'trip.txt')).toEqual({ text: 'Unsaved changes to trip.txt', tone: 'attention' });
    const written = fmt.nextSave(inFile, 'file-saved');
    expect(fmt.wouldLose(written)).toBe(false);
    expect(fmt.describeSave(written, 'trip.txt')).toEqual({ text: 'Saved to trip.txt', tone: 'saved' });
  });
  it('keeps words saved to a file even when the browser refuses them', () => {
    const s = play('edit', 'file-saved', 'store-failed');
    expect(fmt.wouldLose(s)).toBe(true);
    expect(fmt.describeSave(s, 'a.txt').tone).toBe('attention');
  });
  it('forgets the file when another draft opens, but not a storage failure', () => {
    expect(play('file-opened', 'edit', 'opened').file).toBe('none');
    expect(play('store-failed', 'opened').browser).toBe('failed');
  });
  it('rejects an unknown event', () => {
    expect(() => fmt.nextSave(fmt.KEPT, 'saved')).toThrow(/unknown save event/);
  });
});

describe('shortcuts', () => {
  it('writes ⌘ on Apple platforms and Ctrl elsewhere', () => {
    expect(fmt.usesCommand({ platform: 'MacIntel' })).toBe(true);
    expect(fmt.usesCommand({ userAgentData: { platform: 'macOS' }, platform: '' })).toBe(true);
    expect(fmt.usesCommand({ platform: 'iPhone' })).toBe(true);
    expect(fmt.usesCommand({ platform: 'Win32' })).toBe(false);
    expect(fmt.usesCommand({ userAgentData: { platform: 'Linux' } })).toBe(false);
    expect(fmt.usesCommand(undefined)).toBe(false);
    expect(fmt.shortcut('S', true)).toBe('⌘S');
    expect(fmt.shortcut('S', true, true)).toBe('⇧⌘S');
    expect(fmt.shortcut('S', false)).toBe('Ctrl+S');
    expect(fmt.shortcut('S', false, true)).toBe('Ctrl+Shift+S');
  });
});
