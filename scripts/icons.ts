/*
  Writes the extension's icon files from the buddy itself (src/ui/buddy/icon.ts),
  so the icons look like the buddy in the popup and on the page. Run `pnpm icons`
  after changing the buddy's face. Needs rsvg-convert (`brew install librsvg`).

  The toolbar button is repainted at run time in the user's paper colour; these
  files are the lemon buddy Chrome shows before that, and on the extensions page
  and the store.
*/

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { iconTemplate } from './icon-template';
import { iconSvg } from '../src/ui/buddy/icon';

import { PAPERS } from '../src/ui/buddy/palette';

const root = join(import.meta.dirname, '..');
const templates = Object.fromEntries((['clear', 'asleep'] as const).map(mood =>
  [mood, { small: iconTemplate(mood, true), full: iconTemplate(mood, false) }]));
writeFileSync(join(root, 'src/ui/buddy/icon-shapes.json'), JSON.stringify(templates, null, 2) + '\n');
const lemon = (small: boolean) => iconSvg(iconTemplate('clear', small).map(shape =>
  ({ ...shape, fill: shape.fill === 'paper' ? PAPERS.lemon.paper : shape.fill })));
const full = lemon(false);
const small = lemon(true);

writeFileSync(join(root, 'assets/icon.svg'), full);
writeFileSync(join(root, 'site/favicon.svg'), full);

const work = mkdtempSync(join(tmpdir(), 'gf-icons-'));
try {
  for (const size of [16, 32, 48, 128]) {
    const svg = join(work, `${size}.svg`);
    writeFileSync(svg, size < 24 ? small : full);
    execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), svg, '-o', join(root, `public/icon-${size}.png`)]);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log('Wrote assets/icon.svg, site/favicon.svg and public/icon-{16,32,48,128}.png');
