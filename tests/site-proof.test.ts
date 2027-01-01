// The home page is its own demo: its words carry planted mistakes. These hold it to two promises:
// the markup always has the right words, and what it says grammarfree finds, grammarfree finds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { __setWasmUrl, lintLocal } from '../src/core/local';

const html = readFileSync('site/index.html', 'utf8');
const css = readFileSync('site/paper.css', 'utf8');
const tokens = readFileSync('src/ui/tokens.css', 'utf8');
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const SLIP = /<span class="slip"([^>]*)><span class="was" data-was="([^"]*)" aria-hidden="true"><\/span><span class="now">([^<]*)<\/span><\/span>/g;
const slips = [...html.matchAll(SLIP)].map((m) => ({
  tag: m[1]!,
  id: attr(m[1]!, 'id')!,
  kind: attr(m[1]!, 'data-kind')!,
  local: /\sdata-local\b/.test(m[1]!),
  was: m[2]!,
  now: m[3]!,
  fix: attr(m[1]!, 'data-fix') ?? m[3]!,
  at: m.index,
}));
const plain = (s: string) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

describe('the home page as its own demo', () => {
  it('plants eleven, as the page says, across all four kinds', () => {
    expect(slips).toHaveLength(11);
    expect(html.split('class="slip"')).toHaveLength(12);
    expect(html).toContain('We left eleven mistakes');
    expect(html).toContain('with eleven mistakes');
    expect(readFileSync('site/proof.js', 'utf8')).toContain('That was all eleven.');
    expect(html).toContain('data-tag>11<');
    expect(new Set(slips.map((s) => s.kind))).toEqual(new Set(['correctness', 'clarity', 'engagement', 'delivery']));
    for (const s of slips) for (const name of ['data-title', 'data-reason']) expect(attr(s.tag, name), `${s.id} ${name}`).toBeTruthy();
  });

  it('keeps the right words in the markup for search engines, screen readers and no scripts', () => {
    const lines = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>|<(h2|h3|p) class="strip"[^>]*>([\s\S]*?)<\/\2>/g)].map((m) => plain(m[1] ?? m[3]!));
    expect(lines).toEqual([
      'Catch mistakes as you type.',
      'A red squiggle means a word is definitely wrong.',
      'A blue line means you could say it in fewer words.',
      'Green dots sit under words that are dull.',
      'Purple dashes show where you sound unsure.',
      'If it ain’t broke, dismiss it.',
      'Stuck on a tough sentence?',
      'Spelling and grammar are checked on your computer.',
      'Pause it on any site for an hour, or until tomorrow.',
      'Try it on your own writing.',
    ]);
  });

  it('plants every mistake on white paper, where its mark can be seen', () => {
    for (const s of slips) {
      const line = html.slice(html.lastIndexOf('\n', s.at), s.at);
      expect(line, s.id).toMatch(/<h1 |class="strip"/);
    }
  });

  it('never plants a mistake in the facts about privacy or in the install steps', () => {
    const facts = html.slice(html.indexOf('<dl class="facts">'), html.indexOf('</dl>'));
    expect(facts.length).toBeGreaterThan(100);
    for (const part of [facts, readFileSync('site/start.html', 'utf8')]) expect(part).not.toContain('class="slip"');
  });

  it('offers a way to install, put the mistakes back and close in the ending, in either store state', () => {
    const ending = html.match(/<template id="all-clear">[\s\S]*?<\/template>/)?.[0] ?? '';
    expect(ending).toMatch(/<a [^>]*data-install/);
    expect(ending).toMatch(/data-store="live"[^>]*hidden|hidden[^>]*data-store="live"/);
    expect(ending).toMatch(/data-store="pending"/);
    expect(ending).toContain('Put the mistakes back');
    expect(ending).toContain('Close');
  });

  it('draws the marks with the strokes and colours of the extension', () => {
    const themes = tokens.split('@media (prefers-color-scheme: dark)');
    const drawn = css.split('@media (prefers-color-scheme: dark)');
    for (const kind of ['correctness', 'clarity', 'engagement', 'delivery']) {
      const shape = new RegExp(`--gf-stroke-${kind}: url\\([^)]*?( d='[^']*'| r='[^']*')`).exec(tokens)![1]!;
      for (const i of [0, 1]) {
        const colour = new RegExp(`--gf-${kind}: #(\\w{6})`).exec(themes[i]!)![1]!;
        const mark = drawn[i]!.split('\n').find((l) => l.includes(`--mark-${kind}:`))!;
        expect(mark, kind).toContain(shape);
        expect(mark, kind).toContain(`%23${colour}`);
      }
    }
  });
});

describe('the pages in states a click can leave them in', () => {
  it('keeps a mistake put back while the page is paused out of the tab order, until it wakes up', () => {
    const js = readFileSync('site/proof.js', 'utf8');
    const arm = js.match(/  function arm\(slip\) \{[\s\S]*?\n  \}\n/)![0];
    const tabIndex = (paused: boolean) => {
      const slip = { dataset: { now: 'word' }, tabIndex: 5, setAttribute() {} };
      new Function('slip', 'paused', 'wrong', `${arm}; arm(slip);`)(slip, paused, () => 'wrod');
      return slip.tabIndex;
    };
    expect(tabIndex(true)).toBe(-1);
    expect(tabIndex(false)).toBe(0);
    expect(js).toContain('for (const slip of left()) slip.tabIndex = on ? -1 : 0;');
  });

  it('shows the list of notes on a phone after the sidebar was closed in a wider window', () => {
    const notes = readFileSync('site/notes.css', 'utf8');
    const closed = (rules: string) => /\.notes-app\[data-sidebar="closed"\] \.notes-side \{[^}]*visibility: (\w+)/.exec(rules)?.[1];
    const [wide, phone] = notes.split('@media (max-width: 720px)');
    expect(closed(wide!)).toBe('hidden');
    expect(closed(phone!)).toBe('visible');
  });
});

describe('the mistakes the page says are found on your computer', () => {
  __setWasmUrl(new URL('../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm', import.meta.url).href);

  it('are found by Harper, which offers the same fix first', async () => {
    const local = slips.filter((s) => s.local);
    expect(local.map((s) => s.id)).toEqual(slips.filter((s) => s.kind === 'correctness').map((s) => s.id));
    for (const s of local) {
      const from = Math.max(html.lastIndexOf('<h', s.at), html.lastIndexOf('<p', s.at));
      const block = html.slice(from, html.indexOf('</', html.indexOf('</span></span>', s.at) + 14));
      const text = plain(block.replace(SLIP, (_, _tag, was) => was));
      const found = (await lintLocal(text, { dialect: 'american', dictionary: [] })).find((x) => x.original === s.was);
      expect(found?.category, text).toBe('correctness');
      expect(found?.title, text).toBe(attr(s.tag, 'data-title'));
      expect(found?.replacements[0], text).toBe(s.fix);
    }
  }, 60_000);
});
