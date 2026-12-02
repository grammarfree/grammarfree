import { describe, expect, it } from 'vitest';
import { adapterFor } from '../src/content/sites';

describe('site adapters', () => {
  it('picks an adapter by host', () => {
    expect(adapterFor({ hostname: 'mail.google.com', pathname: '/' })?.id).toBe('gmail');
    expect(adapterFor({ hostname: 'www.facebook.com', pathname: '/' })?.id).toBe('facebook');
    expect(adapterFor({ hostname: 'docs.google.com', pathname: '/document/d/x/edit' })?.id).toBe('docs');
    expect(adapterFor({ hostname: 'docs.google.com', pathname: '/spreadsheets/d/x' })).toBeNull();
    expect(adapterFor({ hostname: 'example.com', pathname: '/' })).toBeNull();
  });

  it('refuses unverified Google Docs replacements', () => {
    const docs = adapterFor({ hostname: 'docs.google.com', pathname: '/document/d/x/edit' })!;
    expect(docs.replace!(null as unknown as HTMLElement, 0, 4, 'safe', null)).toBe(false);
  });

  it('skips Gmail quotes and signatures', () => {
    const el = (cls: string[], attrs: string[] = []) => ({ classList: { contains: (c: string) => cls.includes(c) }, hasAttribute: (a: string) => attrs.includes(a) }) as unknown as Element;
    const skip = adapterFor({ hostname: 'mail.google.com', pathname: '/' })!.skip!;
    expect(skip(el(['gmail_quote']))).toBe(true);
    expect(skip(el(['gmail_signature']))).toBe(true);
    expect(skip(el([]))).toBe(false);
  });

  /** A stand-in for the bits of an element the adapters read. */
  const node = (o: { attrs?: Record<string, string>; closest?: string[]; editable?: boolean; cls?: string[] } = {}) =>
    ({
      getAttribute: (a: string) => o.attrs?.[a] ?? null,
      hasAttribute: (a: string) => a in (o.attrs ?? {}),
      closest: (sel: string) => (o.closest?.some((c) => sel.includes(c)) ? ({ getAttribute: () => null }) : null),
      isContentEditable: o.editable ?? true,
      classList: { contains: (c: string) => !!o.cls?.includes(c) },
    }) as unknown as HTMLElement;

  it('checks the Gmail message body but not addresses, subject or search', () => {
    const g = adapterFor({ hostname: 'mail.google.com', pathname: '/' })!;
    const body = node({ attrs: { role: 'textbox', 'aria-label': 'Message Body', g_editable: 'true' } });
    expect(g.field!(body)).toBe(body);
    expect(g.field!(node({ attrs: { role: 'textbox', 'aria-label': 'To' } }))).toBeNull();
    expect(g.field!(node({ attrs: { name: 'subjectbox' } }))).toBeNull();
    expect(g.field!(node({ attrs: { role: 'textbox', 'aria-label': 'Search mail' } }))).toBeNull();
    expect(g.field!(node({ closest: ['[role="search"]'], attrs: { role: 'textbox' } }))).toBeNull();
    expect(g.field!(node({ attrs: { role: 'textbox', 'aria-readonly': 'true' } }))).toBeNull();
    // Not editable: defer to the generic rules.
    expect(g.field!(node({ attrs: { role: 'textbox' }, editable: false }))).toBeUndefined();
  });

  it('skips the whole quoted Gmail thread, not just the blockquote', () => {
    const skip = adapterFor({ hostname: 'mail.google.com', pathname: '/' })!.skip!;
    for (const c of ['gmail_quote', 'gmail_attr', 'gmail_extra', 'gmail_signature', 'adL']) expect(skip(node({ cls: [c] }))).toBe(true);
    expect(skip(node())).toBe(false);
  });

  it('checks Facebook editors but not search or read-only boxes, and skips mention chips', () => {
    const fb = adapterFor({ hostname: 'www.facebook.com', pathname: '/' })!;
    /** A focused element whose nearest editor root is `root` (null: not inside one). */
    const inside = (root: object | null) => ({ closest: () => root }) as unknown as HTMLElement;
    const root = (o: { search?: boolean; readonly?: boolean } = {}) => ({
      getAttribute: (a: string) => (a === 'aria-readonly' && o.readonly ? 'true' : null),
      closest: () => (o.search ? {} : null),
    });
    const plain = root();
    expect(fb.field!(inside(plain))).toBe(plain);
    expect(fb.field!(inside(null))).toBeUndefined();
    expect(fb.field!(inside(root({ search: true })))).toBeNull();
    expect(fb.field!(inside(root({ readonly: true })))).toBeNull();
    expect(fb.skip!(node({ attrs: { 'data-lexical-decorator': 'true' } }))).toBe(true);
    expect(fb.skip!(node({ attrs: { 'data-lexical-mention': '' } }))).toBe(true);
    expect(fb.skip!(node())).toBe(false);
  });

  it('keeps Docs reading and refusing edits', () => {
    const docs = adapterFor({ hostname: 'docs.google.com', pathname: '/document/d/x/edit' })!;
    expect(docs.replace!(null as unknown as HTMLElement, 0, 1, 'x', null)).toBe(false);
  });
});
