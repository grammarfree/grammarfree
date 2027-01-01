// The website as Alchemy uploads it: every page staged from site/ with its shared head, header,
// footer and docs menu filled in, and every link inside it answered.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stageAndServe, type StagedSite } from './helpers/site';

let site: StagedSite;
let pages: { file: string; route: string; html: string }[];

const routeOf = (file: string) => {
  const path = file.replace(/\.html$/, '');
  if (path === 'index') return '/';
  if (path.endsWith('/index')) return `/${path.slice(0, -'index'.length)}`;
  return `/${path}`;
};

beforeAll(async () => {
  site = await stageAndServe();
  pages = readdirSync(site.dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.html'))
    .map((file) => ({ file, route: routeOf(file), html: readFileSync(join(site.dir, file), 'utf8') }));
}, 60_000);
afterAll(() => site?.stop());

const count = (html: string, needle: string) => html.split(needle).length - 1;
// frame.html is the comment box the try page embeds; 404.html is served at any missing path.
const chromeless = new Set(['frame.html']);

describe('staged pages', () => {
  it('stages every source page and leaves no marker or partial behind', () => {
    expect(pages.map((p) => p.file)).toEqual(expect.arrayContaining(['index.html', 'start.html', 'try.html', 'notes.html', 'docs/index.html', '404.html']));
    expect(readdirSync(site.dir)).not.toContain('_partials');
    for (const { file, html } of pages) expect(html, file).not.toMatch(/<!--gf:/);
  });

  it('gives each page one head in order, one header and one footer', () => {
    for (const { file, html } of pages) {
      expect(html.indexOf('<meta charset="utf-8">'), file).toBe(html.indexOf('<head>') + '<head>\n'.length);
      const head = html.slice(0, html.indexOf('</head>'));
      expect(count(head, '<title>'), file).toBe(1);
      expect(count(html, '<meta charset'), file).toBe(1);
      if (chromeless.has(file)) continue;
      expect(count(html, 'class="site-head"'), file).toBe(1);
      expect(count(html, 'class="site-foot"'), file).toBe(1);
      expect(count(html, 'href="/site.css"'), file).toBe(1);
    }
  });

  it('gives every page with a link preview the share picture, once', () => {
    const tags = [
      '<meta property="og:image" content="https://grammarfree.co/images/share.png">',
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      '<meta property="og:image:alt" content="grammarfree\'s yellow sticky-note buddy above the words: Clear writing. Still your voice.">',
      '<meta name="twitter:card" content="summary_large_image">',
    ];
    const previewed = pages.filter((p) => p.html.includes('property="og:title"'));
    expect(previewed.map((p) => p.route)).toEqual(expect.arrayContaining(['/', '/start', '/try', '/privacy', '/docs/privacy', '/changelog']));
    for (const { file, html } of previewed) {
      for (const tag of tags) {
        expect(count(html, tag), `${file} ${tag}`).toBe(1);
        expect(count(html, tag.slice(0, tag.indexOf(' content='))), `${file} ${tag}`).toBe(1);
      }
    }
    // The size in the tags is the size in the PNG's header.
    const picture = readFileSync(join(site.dir, 'images/share.png'));
    expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('marks where you are in the header and the docs menu', () => {
    const at = (route: string) => pages.find((p) => p.route === route)!.html;
    const current = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*aria-current="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(current(at('/'))).toEqual(['/ page']);
    expect(current(at('/notes'))).toEqual(['/notes page']);
    // The header's Install button is the page itself; the setup page stands on its own, outside the docs menu.
    expect(current(at('/start'))).toEqual(['/start page']);
    // In docs, the header's Docs link shows the section; the docs menu shows the page.
    expect(current(at('/docs/checks'))).toEqual(['/docs/ true', '/docs/checks page']);
    expect(current(at('/docs/'))).toEqual(['/docs/ page', '/docs/ page']);
    for (const { route, html } of pages) {
      if (!html.includes('class="docs-nav"')) continue;
      expect(count(html, 'class="docs-nav"'), route).toBe(1);
      expect(count(html, 'id="docs-links"'), route).toBe(1);
    }
  });

  it('draws every still buddy with ids unique to its page', () => {
    for (const { file, html } of pages) {
      const ids = [...html.matchAll(/\bid="(gfb-[\w-]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size, file).toBe(ids.length);
      for (const ref of html.matchAll(/url\(#(gfb-[\w-]+)\)/g)) expect(ids, file).toContain(ref[1]);
    }
  });

  it('inlines every token the extension defines into site.css', () => {
    const css = readFileSync(join(site.dir, 'site.css'), 'utf8');
    expect(css).not.toContain('gf:tokens');
    expect(css).not.toContain("@import './buddy.css'");
    const tokens = readFileSync('src/ui/tokens.css', 'utf8');
    for (const [, name] of tokens.matchAll(/(--gf-[\w-]+)\s*:/g)) expect(css, name).toContain(`${name}:`);
    for (const [, font] of css.matchAll(/url\(['"]?(\/fonts\/[^'")]+)/g)) {
      expect(readdirSync(join(site.dir, 'fonts')), font).toContain(font!.slice('/fonts/'.length));
    }
  });
});

describe('links', () => {
  it('answers every internal link directly, and every anchor exists', async () => {
    const targets = new Map<string, Set<string>>();
    for (const { route, html } of pages) {
      for (const [, href] of html.matchAll(/\shref="([^"]+)"/g)) {
        if (!href!.startsWith('/') || href!.startsWith('//')) continue;
        const [path, hash] = href!.split('#') as [string, string | undefined];
        const key = path || route;
        if (!targets.has(key)) targets.set(key, new Set());
        if (hash) targets.get(key)!.add(hash);
      }
      for (const [, hash] of html.matchAll(/\shref="#([^"]+)"/g)) {
        if (!targets.has(route)) targets.set(route, new Set());
        targets.get(route)!.add(hash!);
      }
    }
    const broken: string[] = [];
    for (const [path, hashes] of targets) {
      if (path === '/buddy.js' || path === '/buddy-lab.js') continue; // built by vite, not staged
      const response = await fetch(site.base + path, { redirect: 'manual' });
      if (response.status !== 200) {
        broken.push(`${path} ${response.status}`);
        continue;
      }
      const body = await response.text();
      for (const hash of hashes) if (!body.includes(`id="${hash}"`)) broken.push(`${path}#${hash}`);
    }
    expect(broken).toEqual([]);
  });

  it('serves the not-found page for a missing path, with or without a slash', async () => {
    for (const path of ['/nope', '/nope/']) {
      const response = await fetch(site.base + path, { redirect: 'manual' });
      expect(response.status, path).toBe(404);
      expect(await response.text(), path).toContain('class="site-head"');
    }
  });

  it('generates sitemap.xml, robots.txt and _headers without noindex pages', () => {
    const sitemap = readFileSync(join(site.dir, 'sitemap.xml'), 'utf8');
    expect(sitemap).toContain('<loc>https://grammarfree.co/</loc>');
    expect(sitemap).toContain('<loc>https://grammarfree.co/notes</loc>');
    expect(sitemap).toContain('<loc>https://grammarfree.co/docs/</loc>');
    expect(sitemap).not.toContain('buddy-lab');
    expect(sitemap).not.toContain('/frame');
    expect(sitemap).not.toContain('404');

    const robots = readFileSync(join(site.dir, 'robots.txt'), 'utf8');
    expect(robots).toContain('Sitemap: https://grammarfree.co/sitemap.xml');
    expect(robots).toContain('Disallow: /buddy-lab');

    const headers = readFileSync(join(site.dir, '_headers'), 'utf8');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('/fonts/*');
    expect(headers).toContain('X-Frame-Options: SAMEORIGIN');
  });

  it('omits dev-only buddy-lab when staged with --no-lab for production', async () => {
    const prod = await stageAndServe({ noLab: true });
    try {
      expect(readdirSync(prod.dir)).not.toContain('buddy-lab.html');
      const lab = await fetch(prod.base + '/buddy-lab', { redirect: 'manual' });
      expect(lab.status).toBe(404);
      const home = await fetch(prod.base + '/');
      expect(home.status).toBe(200);
    } finally {
      await prod.stop();
    }
  });
});
