// The home page is its own demo: its words carry planted mistakes. These hold it to two promises:
// the markup always has the right words, and what it says grammarfree finds, grammarfree finds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { __setWasmUrl, lintLocal } from '../src/core/local';

const html = readFileSync('site/index.html', 'utf8');
const css = readFileSync('site/proof.css', 'utf8');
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
  it('plants ten, as the page says, across all four kinds', () => {
    expect(slips).toHaveLength(10);
    expect(html.split('class="slip"')).toHaveLength(11);
    expect(html).toContain('We left ten mistakes');
    expect(new Set(slips.map((s) => s.kind))).toEqual(new Set(['correctness', 'clarity', 'engagement', 'delivery']));
    for (const s of slips) for (const name of ['data-title', 'data-reason']) expect(attr(s.tag, name), `${s.id} ${name}`).toBeTruthy();
  });

  it('keeps the right words in the markup for search engines, screen readers and no scripts', () => {
    const headings = [...html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>|<p class="said line">([\s\S]*?)<\/p>/g)].map((m) => plain(m[1] ?? m[2]!));
    expect(headings).toEqual([
      'Catch mistakes as you type.',
      'What the four marks mean',
      'A red squiggle means a word is definitely wrong.',
      'A blue line means you could say it in fewer words.',
      'Green dots sit under words that are dull.',
      'Purple dashes show where you sound unsure.',
      'If it ain’t broke, dismiss it.',
      'The sticky note keeps count. Its face shows how you’re doing.',
      'Spelling and grammar are checked on your computer.',
      'Try it on your own writing.',
    ]);
  });

  it('puts every change in a note beside its line', () => {
    for (const s of slips) {
      const note = html.slice(html.indexOf(`data-for="${s.id}"`)).match(/<del>([^<]*)<\/del> <ins>([^<]*)<\/ins>/)!;
      expect([note[1]!.replace('’', "'"), note[2]], s.id).toEqual([s.was.replace('’', "'"), s.fix]);
    }
  });

  it('never plants a mistake in the facts about privacy or in the install steps', () => {
    const facts = html.slice(html.indexOf('<dl class="facts">'), html.indexOf('</dl>'));
    const steps = html.slice(html.indexOf('<ol class="short-steps">'), html.indexOf('</ol>'));
    for (const part of [facts, steps, readFileSync('site/start.html', 'utf8')]) expect(part).not.toContain('class="slip"');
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
