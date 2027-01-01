import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES, blankStyle, cleanStoredStyles, duplicateStyle, exportStyles, findStyle, freeName, importStyles,
  STYLE_LIMITS, styleForHost, styleFragment, validateStyle,
} from '../src/core/styles';
import { rewritePrompt, composePrompt } from '../src/core/prompt';
import { DEFAULT_SETTINGS } from '../src/core/storage';
import type { WritingStyle } from '../src/core/types';

const mine = (o: Partial<WritingStyle> = {}): WritingStyle => ({ ...blankStyle(), id: 'style:mine', name: 'Cover letters', ...o });

describe('validateStyle', () => {
  it('fills optional fields with defaults and trims text', () => {
    const c = validateStyle({ name: '  Short notes ', audience: ' Team ' });
    expect(c).toMatchObject({ ok: true, value: { name: 'Short notes', audience: 'Team', tone: 'neutral', formality: 'neutral', length: 'balanced' } });
    expect(c.ok && c.value.id).toMatch(/^style:/);
  });

  it('keeps a well-formed id and replaces anything else', () => {
    expect(validateStyle({ name: 'A', id: 'style:abc-1' })).toMatchObject({ value: { id: 'style:abc-1' } });
    const c = validateStyle({ name: 'A', id: 'builtin:professional' });
    expect(c.ok && c.value.id).not.toBe('builtin:professional');
  });

  it('explains what is wrong, naming the style', () => {
    expect(validateStyle({})).toEqual({ ok: false, error: 'This style needs a name.' });
    expect(validateStyle('x', 'Style 3')).toEqual({ ok: false, error: "Style 3 isn't a style object." });
    expect(validateStyle({ name: 'A', tone: 'grumpy' }, 'Style 2')).toEqual({
      ok: false, error: 'Style 2 (A): “tone” should be one of neutral, warm, confident, direct, playful, diplomatic.',
    });
    expect(validateStyle({ name: 'A', example: 4 })).toMatchObject({ ok: false, error: expect.stringContaining('“example” should be text') });
    expect(validateStyle({ name: 'x'.repeat(STYLE_LIMITS.name + 1) })).toMatchObject({ ok: false, error: expect.stringContaining('longer than 60') });
  });
});

describe('cleanStoredStyles', () => {
  it('drops damaged entries and duplicate ids instead of failing', () => {
    const out = cleanStoredStyles([{ name: 'A', id: 'style:a' }, null, { tone: 'warm' }, { name: 'B', id: 'style:a' }]);
    expect(out.map((s) => s.name)).toEqual(['A', 'B']);
    expect(new Set(out.map((s) => s.id)).size).toBe(2);
    expect(cleanStoredStyles('nope')).toEqual([]);
  });
});

describe('import and export', () => {
  it('round-trips the user\'s styles with new ids', () => {
    const a = mine({ tone: 'warm', example: 'Hi there!' });
    const text = exportStyles([a]);
    expect(JSON.parse(text)).toMatchObject({ format: 'grammarfree-styles', version: 1 });
    expect(text).not.toContain('style:mine');
    const back = importStyles(text, []);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value).toHaveLength(1);
    const { id, ...rest } = back.value[0]!;
    const { id: _old, ...want } = a;
    expect(rest).toEqual(want);
    expect(id).not.toBe(a.id);
  });

  it('renames styles that clash with existing or built-in names', () => {
    const file = JSON.stringify([{ name: 'Professional' }, { name: 'Cover letters' }, { name: 'Cover letters' }]);
    const r = importStyles(file, [mine()]);
    expect(r.ok && r.value.map((s) => s.name)).toEqual(['Professional 2', 'Cover letters 2', 'Cover letters 3']);
  });

  it('takes a bare array or a single style', () => {
    expect(importStyles('[{"name":"A"}]', [])).toMatchObject({ ok: true });
    expect(importStyles('{"name":"A"}', [])).toMatchObject({ ok: true, value: [{ name: 'A' }] });
  });

  it('rejects bad files with friendly messages and imports nothing', () => {
    expect(importStyles('{oops', [])).toMatchObject({ ok: false, error: expect.stringContaining("isn't valid JSON") });
    expect(importStyles('{"format":"other","styles":[]}', [])).toMatchObject({ ok: false, error: "That file isn't a grammarfree styles file." });
    expect(importStyles('{"format":"grammarfree-styles","version":9,"styles":[{"name":"A"}]}', [])).toMatchObject({ ok: false, error: expect.stringContaining('newer grammarfree') });
    expect(importStyles('{"styles":[]}', [])).toEqual({ ok: false, error: 'That file has no styles in it.' });
    expect(importStyles('{"styles":"x"}', [])).toMatchObject({ ok: false, error: expect.stringContaining('should be a list') });
    expect(importStyles('42', [])).toEqual({ ok: false, error: "That file doesn't contain any styles." });
    expect(importStyles('[{"name":"A"},{"name":"B","length":"epic"}]', [])).toMatchObject({ ok: false, error: expect.stringMatching(/^Style 2 \(B\): “length”/) });
    const full = Array.from({ length: STYLE_LIMITS.count }, (_, i) => mine({ id: `style:${i}`, name: `S${i}` }));
    expect(importStyles('[{"name":"A"}]', full)).toMatchObject({ ok: false, error: expect.stringContaining('up to 50') });
  });
});

describe('picking a style', () => {
  const s = { ...DEFAULT_SETTINGS, styles: [mine()], activeStyle: 'builtin:friendly', siteStyles: { 'mail.example': 'style:mine', 'gone.example': 'style:deleted' } };

  it('uses the site\'s style, then the active one', () => {
    expect(styleForHost(s, 'mail.example')?.name).toBe('Cover letters');
    expect(styleForHost(s, 'other.example')?.id).toBe('builtin:friendly');
    expect(styleForHost(s, 'gone.example')?.id).toBe('builtin:friendly');
    expect(styleForHost({ ...s, activeStyle: null }, 'other.example')).toBeUndefined();
    expect(findStyle(s, null)).toBeUndefined();
  });

  it('duplicates with a free name and a new id', () => {
    const copy = duplicateStyle(BUILTIN_STYLES[0]!, [mine({ name: 'Professional copy' })]);
    expect(copy.name).toBe('Professional copy 2');
    expect(copy.id).toMatch(/^style:/);
    expect(freeName('New style', ['new style', 'New style 2'])).toBe('New style 3');
  });

  it.each([50, 53, 56, STYLE_LIMITS.name])('duplicates a style with a name of %i characters so that every copy stays', (length) => {
    const styles = [mine({ name: 'x'.repeat(length) })];
    for (let i = 0; i < 12; i++) styles.push(duplicateStyle(styles[0]!, styles));
    expect(styles[1]!.name).toMatch(/^x+ copy$/);
    expect(styles[12]!.name).toMatch(/^x+ copy 12$/);
    expect(cleanStoredStyles(styles)).toEqual(styles);
  });

  it('finds a free name for a name at the length limit', () => {
    const long = 'x'.repeat(STYLE_LIMITS.name);
    const free = freeName(long, [long]);
    expect(free.length).toBeLessThanOrEqual(STYLE_LIMITS.name);
    expect(free.endsWith(' 2')).toBe(true);
    expect(importStyles(exportStyles([mine({ name: long }), mine({ name: long })]), []).ok).toBe(true);
  });
});

describe('styleFragment', () => {
  it('states every set field, and the example as data', () => {
    const f = styleFragment(mine({ tone: 'confident', formality: 'formal', length: 'concise', audience: 'Hiring managers', goal: 'Get an interview', instructions: 'No clichés.', example: 'I build things.' }));
    expect(f).toContain('Writing style “Cover letters”');
    expect(f).toContain('Tone: confident and assured, without hedging. Formality: formal.');
    expect(f).toContain('Keep it concise');
    expect(f).toContain('- Audience: Hiring managers');
    expect(f).toContain('- Goal: Get an interview');
    expect(f).toContain('- Also: No clichés.');
    expect(f).toContain('<example>\nI build things.\n</example>');
  });

  it('leaves out empty fields', () => {
    const f = styleFragment(mine());
    expect(f).not.toContain('Audience');
    expect(f).not.toContain('<example>');
  });

  it('goes into rewrite and draft prompts', () => {
    const style = mine();
    expect(rewritePrompt('restyle', undefined, DEFAULT_SETTINGS.goals, 'british', style)).toContain(styleFragment(style));
    expect(rewritePrompt('restyle', undefined, DEFAULT_SETTINGS.goals, 'british', style)).toContain('Rewrite it in the writing style below');
    expect(rewritePrompt('shorten', undefined, DEFAULT_SETTINGS.goals, 'british')).not.toContain('Writing style');
    expect(composePrompt(DEFAULT_SETTINGS.goals, 'american', style)).toContain(styleFragment(style));
  });
});
