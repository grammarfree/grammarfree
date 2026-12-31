import { describe, expect, it } from 'vitest';
import { bringToFront, clampSize, defaultLayout, focusPreview, frontOf, LIMITS, parseLayout, PANELS, resize, toggle, visibleIn, type PanelId } from '../src/lab/shell/layout';

const ALL = PANELS.map((p) => p.id) as PanelId[];

describe('lab layout', () => {
  it('shows the preview, sheet, notation, inspector and timeline by default', () => {
    const l = defaultLayout();
    for (const id of ['preview', 'sheet', 'notation', 'inspector', 'timeline'] as const) expect(l.shown[id]).toBe(true);
    for (const id of ['typescript', 'model'] as const) expect(l.shown[id]).toBe(false);
  });

  it('lists a dock\'s showing panels in a fixed order, only those offered', () => {
    const l = toggle(defaultLayout(), 'typescript', true);
    expect(visibleIn(l, 'left', ALL)).toEqual(['sheet', 'notation', 'typescript']);
    expect(visibleIn(l, 'left', ['notation'])).toEqual(['notation']);
    expect(visibleIn(l, 'bottom', ['preview'])).toEqual([]);
  });

  it('showing a panel brings it to the front; hiding the front falls back to the next', () => {
    let l = toggle(defaultLayout(), 'typescript', true);
    expect(frontOf(l, 'left', ALL)).toBe('typescript');
    l = toggle(l, 'typescript', false);
    expect(frontOf(l, 'left', ALL)).toBe('sheet');
    l = toggle(l, 'sheet', false);
    expect(frontOf(l, 'left', ALL)).toBe('notation');
    l = toggle(l, 'notation', false);
    expect(frontOf(l, 'left', ALL)).toBeNull();
  });

  it('bringToFront picks a tab without changing what is showing', () => {
    const l = bringToFront(toggle(defaultLayout(), 'typescript', true), 'notation');
    expect(frontOf(l, 'left', ALL)).toBe('notation');
    expect(l.shown.typescript).toBe(true);
  });

  it('toggle does not mutate its input', () => {
    const l = defaultLayout();
    toggle(l, 'model', true);
    expect(l.shown.model).toBe(false);
  });

  it('focusPreview hides everything but the preview', () => {
    const l = focusPreview(defaultLayout());
    expect(ALL.filter((id) => l.shown[id])).toEqual(['preview']);
    expect(frontOf(l, 'center', ALL)).toBe('preview');
  });

  it('clamps and rounds dock sizes', () => {
    expect(clampSize('left', 5)).toBe(LIMITS.left[0]);
    expect(clampSize('right', 5000)).toBe(LIMITS.right[1]);
    expect(clampSize('bottom', 200.4)).toBe(200);
    expect(resize(defaultLayout(), 'bottom', 9999).size.bottom).toBe(LIMITS.bottom[1]);
  });

  it('reads a saved layout and tolerates junk', () => {
    expect(parseLayout(null)).toEqual(defaultLayout());
    expect(parseLayout('x')).toEqual(defaultLayout());
    const l = parseLayout({
      shown: { notation: false, model: true, nope: true, timeline: 'yes' },
      tab: { left: 'typescript', right: 'timeline', bottom: 3 },
      size: { left: 99999, right: 'wide', bottom: NaN },
    });
    expect(l.shown.notation).toBe(false);
    expect(l.shown.model).toBe(true);
    expect(l.shown.timeline).toBe(true);
    expect('nope' in l.shown).toBe(false);
    expect(l.tab.left).toBe('typescript');
    expect(l.tab.right).toBeUndefined();
    expect(l.size).toEqual({ left: LIMITS.left[1], right: defaultLayout().size.right, bottom: defaultLayout().size.bottom });
  });

  it('survives a JSON round trip', () => {
    const l = resize(toggle(defaultLayout(), 'model', true), 'left', 444);
    expect(parseLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });
});
