import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THOUGHT_DOODLES } from '../src/ui/buddy/face';
import { ideaDoodleStyle, redrawStillBuddies, stillBuddy } from '../src/ui/buddy/still';

const site = join(import.meta.dirname, '..', 'site');
const pages = readdirSync(site, { recursive: true, encoding: 'utf8' }).filter((p) => p.endsWith('.html'));

describe('the site\'s still buddies', () => {
  it.each(pages)('%s matches the engine (run pnpm site:buddies)', (page) => {
    const html = readFileSync(join(site, page), 'utf8');
    expect(redrawStillBuddies(html)).toBe(html);
  });

  it('draws the paper, the peeking sheets and the face, with no old parts', () => {
    const svg = stillBuddy('clear', 't');
    expect(svg.match(/<path d="M3\.5 3\.5h17v17h-17z"/g)).toHaveLength(2);
    expect(svg).toContain('<use href="#t-face"');
    expect(svg).not.toMatch(/class="(note|fold|face|eye|mouth)"/);
  });

  it('folds with the mood it holds still in', () => {
    // Ideas come out of the note as little cut-outs of coloured paper.
    expect(stillBuddy('curious', 't')).toContain(ideaDoodleStyle(THOUGHT_DOODLES.doodles[0]!.color));
    expect(stillBuddy('asleep', 't')).toContain('class="zz"');
  });

  it('keeps the demo marker and gives each buddy its own ids', () => {
    const page = redrawStillBuddies('<svg class="gf-buddy" data-mood="surprised" data-demo-buddy viewBox="0 0 24 24"></svg><svg class="gf-buddy"><g/></svg>');
    expect(page).toContain('data-mood="surprised" data-demo-buddy');
    expect(page).toContain('id="gfb-1-face"');
    expect(page).toContain('id="gfb-2-face"');
  });
});
