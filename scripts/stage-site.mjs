// Builds the website into .output/site, the directory Alchemy deploys and serve-site.mjs serves.
// site/ holds the sources and is only ever read here. Each page names its shared parts with
// markers, filled in from site/_partials:
//   <!--gf:head-->        charset, viewport, the page's title and description, styles, scripts and
//                          link previews; `<!--gf:head no-buddy-->` leaves out /buddy.js.
//                          Lines after the marker stay, after the shared ones.
//   <!--gf:header-->      the skip link and the header, with the current link marked.
//   <!--gf:footer-->      the footer.
//   <!--gf:docs-nav-->    the docs menu, with the current page marked.
//   <!--gf:logo name-->   a provider's logo from src/ui/logos/<name>.svg (the extension draws the
//                          same files), as a decorative inline SVG.
//   <!--gf:face mood-->   the buddy's face alone, for the home page, where the page is its paper.
//   <!--gf:fold name-->   a still of a paper model from the buddy engine.
//   <!--gf:paper-turn id-->  the tucked model's rolled edge, cropped to a wide sheet.
// site.css gets src/ui/tokens.css (the extension's tokens, one source) and buddy.css inlined,
// fonts come from public/fonts (the copy the extension ships), and every buddy picture is redrawn
// from the engine. The bundles (buddy.js, buddy-lab.js) are added afterwards by
// `vite build --config site.vite.config.ts`; `pnpm build:site` runs both.
//
// Alchemy removes its outdir on destroy, so the output must be disposable. `--out <dir>` stages
// somewhere else (the tests use a temporary directory). `--no-lab` (or GF_SITE_NO_LAB=1) omits
// dev-only buddy-lab.html for clean production website deploys.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'site');
const at = process.argv.indexOf('--out');
const target = at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : join(root, '.output', 'site');
const noLab = process.argv.includes('--no-lab') || process.env.GF_SITE_NO_LAB === '1';

// Never empty the sources or the repository by mistake.
const within = (dir, parent) => dir === parent || dir.startsWith(parent + sep);
if (within(source, target) || within(target, source)) {
  throw new Error(`stage-site: refusing to stage into ${target}, which overlaps site/`);
}

const jiti = createJiti(import.meta.url);
const { EYE, GLINT, MOUTH, redrawStillBuddies, stillBuddy } = await jiti.import('../src/ui/buddy/still.ts');
const { BuddyMotion, describe, scene } = await jiti.import('../src/ui/buddy/character.ts');

// Use the real facets and the shadows they cast. Crop out the face and the
// pad, and stretch only the length of the crease to meet the page sheet.
const turnMotion = new BuddyMotion({ mood: 'clear', reduced: true });
turnMotion.hold('tucked', .72);
const turnPaper = scene({ ...turnMotion.step(0), flex: { bow: .42, curl: 0, sag: .08 } }, 500).paper;

/** The face the engine holds in `mood`, without the note it is printed on (src/site/face.tsx draws the live one). */
function stillFace(mood) {
  const f = describe(new BuddyMotion({ mood, reduced: true }).step(0), 600);
  const eyes = ['L', 'R'].map((k) => `<path d="${f[`eye${k}:d`]}" transform="${f[`eye${k}:transform`]}" style="${EYE}"/><circle r="${f[`glint${k}:r`]}" transform="${f[`glint${k}:transform`]}" style="${GLINT}"/>`).join('');
  return `<svg class="face" viewBox="6.5 7.6 11 9.9" aria-hidden="true"><g transform="${f['rig:transform']}"><g transform="${f['look:transform']}">` +
    `<g transform="${f['eyes:transform']}">${eyes}</g><path d="${f['mouth:d']}" transform="${f['mouth:transform']}" style="${MOUTH}"/></g></g></svg>`;
}

function paperTurn(id) {
  const shadow = `turn-${id}-shadow`;
  const panels = turnPaper.slots.map((slot, i) => {
    const clip = `turn-${id}-${i}`;
    const cast = slot.cast && `<clipPath id="${clip}"><path d="${slot.cast.outline}"/></clipPath>` +
      `<path d="${slot.cast.wide}" fill="#211d1a" opacity="${slot.cast.opacity}" clip-path="url(#${clip})" filter="url(#${shadow})"/>`;
    return `<path d="${slot.d}" style="${slot.style}"/>${cast || ''}` +
      (slot.seams.d ? `<path d="${slot.seams.d}" style="${slot.seams.style}" stroke-width="${slot.seams.width}"/>` : '');
  }).join('');
  const edge = turnPaper.ground.d;
  return `<svg class="paper-turn" viewBox="4 14.2 16 6" preserveAspectRatio="none" aria-hidden="true">` +
    `<defs><filter id="${shadow}" filterUnits="userSpaceOnUse" x="3" y="12" width="18" height="9"><feGaussianBlur stdDeviation="0 .19"/></filter></defs>` +
    `<g transform="matrix(1 -.075 0 1 0 .9)">` +
    `<path d="${edge}" transform="translate(0 .43)" fill="#211d1a" opacity="${turnPaper.ground.opacity}" filter="url(#${shadow})"/>` +
    `<path d="${edge}" transform="translate(0 .13)" fill="var(--gf-sticky-back)"/>${panels}</g></svg>`;
}

const partial = (name) => readFileSync(join(source, '_partials', `${name}.html`), 'utf8').replace(/^<!--[\s\S]*?-->\n/, '');
const PARTS = { header: partial('header'), footer: partial('footer'), docsNav: partial('docs-nav') };

/** Provider logos, shared with the extension (src/ui/ProviderIcons.tsx). Gradient ids get a counter so each copy is its own. */
const LOGOS = join(root, 'src/ui/logos');
let logoCount = 0;
function logo(name) {
  const file = join(LOGOS, `${name}.svg`);
  if (!existsSync(file)) throw new Error(`stage-site: no logo src/ui/logos/${name}.svg`);
  const id = `l${++logoCount}`;
  return readFileSync(file, 'utf8')
    .trim()
    .replace(/__ID__/g, id)
    .replace('<svg ', `<svg class="logo" data-logo="${name}" aria-hidden="true" focusable="false" `);
}

/** The address a page is served at: docs/checks.html is /docs/checks, docs/index.html is /docs/. */
function routeOf(page) {
  const path = page.split(sep).join('/').replace(/\.html$/, '');
  if (path === 'index') return '/';
  if (path.endsWith('/index')) return `/${path.slice(0, -'index'.length)}`;
  return `/${path}`;
}

/** Marks the current page, or the current section in the main menu. */
function markCurrent(html, route, sections = false) {
  return html.replace(/<a ([^>]*?)href="([^"]+)"/g, (whole, before, href) => {
    const inSection = href.endsWith('/') && href !== '/' && route.startsWith(href);
    const state = href === route ? 'page' : sections && inSection ? 'true' : null;
    return state ? `<a ${before}href="${href}" aria-current="${state}"` : whole;
  });
}

/** The docs menu, whose button on a phone is the name of the page. */
function docsNav(route) {
  const nav = markCurrent(PARTS.docsNav, route);
  return nav.replace('<!--gf:docs-here-->', () => /aria-current="page"[^>]*>([^<]+)</.exec(nav)?.[1] ?? 'Docs');
}

const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Minimal safe inline markdown (bold, code, links) for human-readable release bullets. */
function inlineMd(s) {
  let out = escHtml(s);
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

/** Renders CHANGELOG.md into one dated strip for each release, for /changelog (overlaid live with GitHub Releases in site.js). */
function renderChangelogReleases() {
  const path = join(root, 'CHANGELOG.md');
  if (!existsSync(path)) return '';
  const md = readFileSync(path, 'utf8');
  const sections = md.split(/^## \[/m).slice(1);
  const cards = [];
  for (const raw of sections) {
    const firstNl = raw.indexOf('\n');
    const head = firstNl >= 0 ? raw.slice(0, firstNl) : raw;
    const body = (firstNl >= 0 ? raw.slice(firstNl + 1) : '').replace(/\n\[[^\]]+\]:\s+https?:\/\/[^\n]+/g, '').trim();
    const hm = head.match(/^([^\]]+)\](?:\s*-\s*(\S+))?/);
    if (!hm) continue;
    const tag = hm[1].trim();
    const date = hm[2]?.trim() ?? '';
    // [Unreleased] is what main has that no beta has yet; numbered sections are tags.
    const unreleased = tag.toLowerCase() === 'unreleased';
    const version = tag.replace(/^v/i, '');
    const isBeta = unreleased || /-beta\.\d+$/.test(version);
    const ghTag = unreleased ? 'unreleased' : `v${version}`;
    const zipUrl = unreleased
      ? null
      : `https://github.com/grammarfree/grammarfree/releases/download/${ghTag}/grammarfree-${version}-chrome.zip`;
    const relUrl = unreleased
      ? 'https://github.com/grammarfree/grammarfree/commits/main'
      : `https://github.com/grammarfree/grammarfree/releases/tag/${ghTag}`;

    const blocks = [];
    let list = [];
    const flushList = () => {
      if (!list.length) return;
      blocks.push(`<ul>${list.map((li) => `<li>${inlineMd(li)}</li>`).join('')}</ul>`);
      list = [];
    };
    for (const line of body.split('\n')) {
      const t = line.trim();
      if (!t) { flushList(); continue; }
      if (t.startsWith('### ')) {
        flushList();
        blocks.push(`<h4>${escHtml(t.slice(4).trim())}</h4>`);
      } else if (t.startsWith('- ')) {
        list.push(t.slice(2).trim());
      } else {
        flushList();
        blocks.push(`<p>${inlineMd(t)}</p>`);
      }
    }
    flushList();

    const label = unreleased ? 'Coming in the next beta' : `grammarfree ${version}`;
    const day = date && new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    cards.push(
      `<article class="release" id="release-${escHtml(ghTag)}">` +
        `<header class="release-head">` +
          (day ? `<time class="release-date" datetime="${escHtml(date)}">${escHtml(day)}</time>` : `<span class="release-date">${unreleased ? 'Next' : escHtml(version)}</span>`) +
          `<h3>${escHtml(label)}</h3>` +
          (isBeta && !unreleased ? `<p>A beta, so expect rough edges.</p>` : '') +
          `<ul class="release-links">` +
            (zipUrl ? `<li><a href="${zipUrl}">Download the zip</a></li>` : '') +
            `<li><a href="${relUrl}">${unreleased ? 'See the commits' : 'See it on GitHub'}</a></li>` +
          `</ul>` +
        `</header>` +
        // What is coming is a long list, so the releases that are out come before it in sight.
        (unreleased
          ? `<details class="release-body prose"><summary>${body.match(/^- /gm)?.length ?? 0} changes so far</summary>${blocks.join('')}</details>`
          : `<div class="release-body prose">${blocks.join('')}</div>`) +
      `</article>`,
    );
  }
  return cards.join('\n');
}

const RELEASES_HTML = renderChangelogReleases();

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const text = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const ORIGIN = 'https://grammarfree.co';
const SHARE_ALT = "grammarfree's yellow sticky-note buddy above the words: Clear writing. Still your voice.";

/** The shared head around a page's own title, description and extra lines. */
function head(inner, page, route) {
  const m = inner.match(/<!--gf:head(?: ([\w-]+))?-->/);
  if (!m) return inner;
  if (m[1] && m[1] !== 'no-buddy') throw new Error(`stage-site: ${page}: unknown option "${m[1]}" in <!--gf:head-->`);
  const lines = inner.split('\n').map((l) => l.trim()).filter(Boolean);
  const title = lines.find((l) => l.startsWith('<title>'));
  if (!title) throw new Error(`stage-site: ${page} has no <title>`);
  const description = lines.find((l) => l.startsWith('<meta name="description"'));
  const own = lines.filter((l) => l !== title && l !== description && !l.startsWith('<!--gf:head'));
  const titleText = text(title.replace(/<\/?title>/g, ''));
  const descText = description?.match(/content="([^"]*)"/)?.[1];
  const indexable = page !== '404.html' && !own.some((l) => /name="robots"[^>]*noindex/i.test(l));
  const canonical = indexable ? `${ORIGIN}${route}` : undefined;
  return [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    title,
    description,
    canonical ? `<link rel="canonical" href="${canonical}">` : undefined,
    '<meta name="color-scheme" content="light dark">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="preload" href="/fonts/atkinson-latin-normal.woff2" as="font" type="font/woff2" crossorigin>',
    '<link rel="stylesheet" href="/site.css">',
    '<script src="/site.js" defer></script>',
    m[1] === 'no-buddy' ? undefined : '<script src="/buddy.js" type="module"></script>',
    ...own,
    ...(descText === undefined
      ? []
      : [
          '<meta property="og:type" content="website">',
          '<meta property="og:site_name" content="grammarfree">',
          canonical ? `<meta property="og:url" content="${canonical}">` : undefined,
          `<meta property="og:title" content="${attr(titleText)}">`,
          `<meta property="og:description" content="${descText}">`,
          `<meta property="og:image" content="${ORIGIN}/images/share.png">`,
          '<meta property="og:image:width" content="1200">',
          '<meta property="og:image:height" content="630">',
          `<meta property="og:image:alt" content="${attr(SHARE_ALT)}">`,
          '<meta name="twitter:card" content="summary_large_image">',
        ]),
  ]
    .filter(Boolean)
    .join('\n') + '\n';
}

/** One page with its shared parts filled in and its buddies drawn. */
function stagePage(html, page) {
  const route = routeOf(page);
  let out = html.replace(/<head>\n([\s\S]*?)<\/head>/, (_, inner) => `<head>\n${head(inner, page, route)}</head>`);
  out = out
    .replace('<!--gf:header-->\n', () => markCurrent(PARTS.header, route, true))
    .replace('<!--gf:footer-->', () => markCurrent(PARTS.footer.trimEnd(), route))
    .replace('<!--gf:docs-nav-->\n', () => docsNav(route))
    .replace('<!--gf:releases-->', () => RELEASES_HTML)
    .replace(/<!--gf:logo ([\w-]+)-->/g, (_, name) => logo(name));
  out = redrawStillBuddies(out).replace(/<!--gf:fold (crane|fan|tucked)-->/g, (_, pose) =>
    stillBuddy(pose === 'tucked' ? 'asleep' : 'clear', `gfb-fold-${pose}`, '', pose, 600))
    .replace(/<!--gf:face (\w+)-->/g, (_, mood) => stillFace(mood))
    .replace(/<!--gf:paper-turn ([\w-]+)-->/g, (_, id) => paperTurn(id));
  const left = out.match(/<!--gf:[\w-]+[^>]*-->/);
  if (left) throw new Error(`stage-site: ${page}: unknown marker ${left[0]}`);
  return out;
}

/** site.css with the extension's tokens and the buddy's styles inlined. */
function stageCss(css) {
  const tokens = readFileSync(join(root, 'src/ui/tokens.css'), 'utf8');
  const buddy = readFileSync(join(source, 'buddy.css'), 'utf8');
  if (!css.includes('/* gf:tokens */')) throw new Error('stage-site: site.css has no /* gf:tokens */ marker');
  return css.replace("@import './buddy.css';", () => buddy.trimEnd()).replace('/* gf:tokens */', () => tokens.trimEnd());
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
const skip = new Set(['_partials', 'fonts', 'buddy.css', 'buddy.js', 'buddy-lab.js', ...(noLab ? ['buddy-lab.html'] : [])]);
for (const entry of readdirSync(source)) {
  if (!skip.has(entry)) cpSync(join(source, entry), join(target, entry), { recursive: true });
}
cpSync(join(root, 'public', 'fonts'), join(target, 'fonts'), { recursive: true });
const indexableRoutes = [];
for (const page of readdirSync(target, { recursive: true, encoding: 'utf8' }).filter((p) => p.endsWith('.html'))) {
  const file = join(target, page);
  const staged = stagePage(readFileSync(file, 'utf8'), page);
  writeFileSync(file, staged);
  if (page !== '404.html' && !/<meta\s+name="robots"[^>]*noindex/i.test(staged)) {
    indexableRoutes.push(routeOf(page));
  }
}
indexableRoutes.sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));
writeFileSync(
  join(target, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    indexableRoutes.map((route) => `  <url><loc>${ORIGIN}${route}</loc></url>`).join('\n') +
    '\n</urlset>\n',
);
writeFileSync(
  join(target, 'robots.txt'),
  ['User-agent: *', 'Allow: /', 'Disallow: /frame', 'Disallow: /buddy-lab', '', `Sitemap: ${ORIGIN}/sitemap.xml`, ''].join('\n'),
);
writeFileSync(
  join(target, '_headers'),
  [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Frame-Options: DENY',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
    '',
    '/frame',
    '  ! X-Frame-Options',
    '  X-Frame-Options: SAMEORIGIN',
    '',
    '/fonts/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n'),
);
writeFileSync(join(target, 'site.css'), stageCss(readFileSync(join(source, 'site.css'), 'utf8')));
if (!existsSync(join(target, 'fonts', 'atkinson-latin-normal.woff2'))) throw new Error('stage-site: public/fonts is missing the site font');
process.stdout.write(`site staged at ${relative(process.cwd(), target) || '.'}${noLab ? ' (prod, no buddy-lab)' : ''}\n`);
