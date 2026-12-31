import { describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '../src/lab/shell/layout';
import { buildMenus, formatHint, nextEnabled, type EditorActions, type MenuContext, type MenuItem } from '../src/lab/shell/menus';

const noop = () => {};
const editor = (over: Partial<EditorActions> = {}): EditorActions => ({
  canUndo: true, canRedo: false, canReset: true, hasNotation: true, hasStep: true, canResetMotion: true,
  undo: noop, redo: noop, reset: noop, copyNotation: noop, copyTypeScript: noop, copyStep: noop,
  exportNotation: noop, exportTypeScript: noop, importNotation: noop, resetMotion: noop, ...over,
});
const ctx = (over: Partial<MenuContext> = {}): MenuContext => ({
  layout: defaultLayout(),
  offered: ['preview', 'sheet', 'notation', 'typescript', 'inspector', 'model', 'timeline'],
  togglePanel: noop, resetLayout: noop, focusPreview: noop,
  editing: true, setEditing: noop,
  models: [{ value: 'crane', label: 'Crane' }, { value: 'dogear', label: 'Dog-ear' }], model: 'crane', openModel: noop,
  canPlay: true, playing: false, play: noop, restart: noop, stepBack: noop, stepNext: noop, canStepBack: true, canStepNext: true,
  flat: noop, folded: noop, cycling: false, toggleCycle: noop, editor: editor(), ...over,
});
const find = (items: MenuItem[], label: string) => items.find((i) => i.kind === 'item' && i.label === label) as Extract<MenuItem, { kind: 'item' }>;
const menu = (c: MenuContext, id: string) => buildMenus(c).find((m) => m.id === id)!.items;

describe('lab menus', () => {
  it('has File, Edit, View and Playback in order', () => {
    expect(buildMenus(ctx()).map((m) => m.label)).toEqual(['File', 'Edit', 'View', 'Playback']);
  });

  it('File lists the models, marks the current one and opens another', () => {
    const openModel = vi.fn();
    const items = menu(ctx({ openModel }), 'file');
    expect(find(items, 'Crane').checked).toBe(true);
    expect(find(items, 'Dog-ear').checked).toBe(false);
    find(items, 'Dog-ear').run();
    expect(openModel).toHaveBeenCalledWith('dogear');
  });

  it('File copies and exports through the editor, and disables them without one', () => {
    const copyNotation = vi.fn();
    const exportTypeScript = vi.fn();
    const items = menu(ctx({ editor: editor({ copyNotation, exportTypeScript }) }), 'file');
    find(items, 'Copy notation').run();
    find(items, 'Export TypeScript file').run();
    expect(copyNotation).toHaveBeenCalledOnce();
    expect(exportTypeScript).toHaveBeenCalledOnce();

    const bare = menu(ctx({ editor: null, editing: false }), 'file');
    for (const l of ['Copy notation', 'Copy as TypeScript', 'Export notation file', 'Export TypeScript file', 'Open notation file…']) expect(find(bare, l).disabled).toBe(true);
    expect(() => find(bare, 'Copy notation').run()).not.toThrow();
  });

  it('File disables notation actions for a model without notation but keeps TypeScript', () => {
    const items = menu(ctx({ editor: editor({ hasNotation: false }) }), 'file');
    expect(find(items, 'Copy notation').disabled).toBe(true);
    expect(find(items, 'Copy as TypeScript').disabled).toBe(false);
  });

  it('Edit reflects what can be undone and redone', () => {
    const undo = vi.fn();
    const items = menu(ctx({ editor: editor({ undo, canUndo: true, canRedo: false }) }), 'edit');
    expect(find(items, 'Undo').disabled).toBe(false);
    expect(find(items, 'Redo').disabled).toBe(true);
    find(items, 'Undo').run();
    expect(undo).toHaveBeenCalledOnce();
    expect(find(menu(ctx({ editor: null }), 'edit'), 'Undo').disabled).toBe(true);
  });

  it('View checks the panels that are showing and toggles one', () => {
    const togglePanel = vi.fn();
    const items = menu(ctx({ togglePanel }), 'view');
    expect(find(items, 'Preview').checked).toBe(true);
    expect(find(items, 'TypeScript').checked).toBe(false);
    find(items, 'TypeScript').run();
    expect(togglePanel).toHaveBeenCalledWith('typescript');
  });

  it('View offers only the panels the workspace has, and the gallery ones when present', () => {
    const browse = menu(ctx({ offered: ['preview', 'sequence', 'moods', 'models', 'matrix', 'sizes'], editor: null }), 'view');
    expect(find(browse, 'Notation')).toBeUndefined();
    expect(find(browse, 'Moods')).toBeDefined();
    const edit = menu(ctx(), 'view');
    expect(find(edit, 'Moods')).toBeUndefined();
    expect(find(edit, 'Timeline')).toBeDefined();
  });

  it('View can focus the preview and reset the layout', () => {
    const focusPreview = vi.fn();
    const resetLayout = vi.fn();
    const items = menu(ctx({ focusPreview, resetLayout }), 'view');
    find(items, 'Focus preview').run();
    find(items, 'Reset layout').run();
    expect(focusPreview).toHaveBeenCalledOnce();
    expect(resetLayout).toHaveBeenCalledOnce();
  });

  it('Playback switches its label with the state and disables without a model', () => {
    expect(find(menu(ctx({ playing: true }), 'play'), 'Pause the folds')).toBeDefined();
    const idle = menu(ctx({ canPlay: false, canStepBack: false, canStepNext: false }), 'play');
    expect(find(idle, 'Play the folds').disabled).toBe(true);
    expect(find(idle, 'Next fold').disabled).toBe(true);
    const stepNext = vi.fn();
    find(menu(ctx({ stepNext }), 'play'), 'Next fold').run();
    expect(stepNext).toHaveBeenCalledOnce();
  });
});

describe('menu keyboard helpers', () => {
  const items: MenuItem[] = [
    { kind: 'label', label: 'x' },
    { kind: 'item', label: 'a', run: noop },
    { kind: 'sep' },
    { kind: 'item', label: 'b', run: noop, disabled: true },
    { kind: 'item', label: 'c', run: noop },
  ];
  it('skips labels, separators and disabled items, and wraps', () => {
    expect(nextEnabled(items, -1, 1)).toBe(1);
    expect(nextEnabled(items, 1, 1)).toBe(4);
    expect(nextEnabled(items, 4, 1)).toBe(1);
    expect(nextEnabled(items, 1, -1)).toBe(4);
    expect(nextEnabled(items, items.length, -1)).toBe(4);
  });
  it('returns -1 when nothing can be chosen', () => {
    expect(nextEnabled([{ kind: 'sep' }], -1, 1)).toBe(-1);
    expect(nextEnabled([], -1, 1)).toBe(-1);
  });
  it('formats hints for Mac and elsewhere', () => {
    expect(formatHint('Shift+Mod+Z', true)).toBe('⇧⌘Z');
    expect(formatHint('Shift+Mod+Z', false)).toBe('Shift+Ctrl+Z');
    expect(formatHint('Space', true)).toBe('Space');
  });
});
