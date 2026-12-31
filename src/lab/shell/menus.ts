/*
  The lab's menus as data: File, Edit, View and Playback. Built from a context of state and actions so
  the menu bar stays a dumb renderer and the contents can be tested without a browser.
*/

import { PANELS, type Layout, type PanelId } from './layout';

export type MenuItem =
  | { kind: 'item'; label: string; run: () => void; hint?: string; disabled?: boolean; checked?: boolean }
  | { kind: 'sep' }
  | { kind: 'label'; label: string };

export interface Menu {
  id: 'file' | 'edit' | 'view' | 'play';
  label: string;
  items: MenuItem[];
}

/** What the Edit and File menus can do to the model being edited; null in the gallery. */
export interface EditorActions {
  canUndo: boolean;
  canRedo: boolean;
  canReset: boolean;
  /** The model is a sculpture, so it has fold notation. */
  hasNotation: boolean;
  /** A step is selected. */
  hasStep: boolean;
  canResetMotion: boolean;
  undo: () => void;
  redo: () => void;
  reset: () => void;
  copyNotation: () => void;
  copyTypeScript: () => void;
  copyStep: () => void;
  exportNotation: () => void;
  exportTypeScript: () => void;
  importNotation: () => void;
  resetMotion: () => void;
}

export interface MenuContext {
  layout: Layout;
  /** The panels this workspace offers (the gallery has fewer than the editor). */
  offered: readonly PanelId[];
  togglePanel: (id: PanelId) => void;
  resetLayout: () => void;
  focusPreview: () => void;
  editing: boolean;
  setEditing: (on: boolean) => void;
  models: { value: string; label: string }[];
  /** The model on the stage, if one is held. */
  model: string | null;
  openModel: (name: string) => void;
  /** A model is held and has folds to play. */
  canPlay: boolean;
  playing: boolean;
  play: () => void;
  restart: () => void;
  stepBack: () => void;
  stepNext: () => void;
  canStepBack: boolean;
  canStepNext: boolean;
  flat: () => void;
  folded: () => void;
  cycling: boolean;
  toggleCycle: () => void;
  editor: EditorActions | null;
}

const item = (label: string, run: () => void, opts: { hint?: string; disabled?: boolean; checked?: boolean } = {}): MenuItem => ({ kind: 'item', label, run, ...opts });
const sep: MenuItem = { kind: 'sep' };

export function buildMenus(c: MenuContext): Menu[] {
  const e = c.editor;
  const off = !e;

  const file: Menu = {
    id: 'file',
    label: 'File',
    items: [
      { kind: 'label', label: 'Open model' },
      ...c.models.map((m) => item(m.label, () => c.openModel(m.value), { checked: m.value === c.model })),
      sep,
      item('Edit this model', () => c.setEditing(!c.editing), { checked: c.editing, disabled: !c.model || c.model === 'flat' }),
      sep,
      item('Copy notation', () => e?.copyNotation(), { disabled: off || !e.hasNotation }),
      item('Copy as TypeScript', () => e?.copyTypeScript(), { disabled: off }),
      item('Export notation file', () => e?.exportNotation(), { disabled: off || !e.hasNotation }),
      item('Export TypeScript file', () => e?.exportTypeScript(), { disabled: off }),
      item('Open notation file…', () => e?.importNotation(), { disabled: off || !e.hasNotation }),
    ],
  };

  const edit: Menu = {
    id: 'edit',
    label: 'Edit',
    items: [
      item('Undo', () => e?.undo(), { hint: 'Mod+Z', disabled: off || !e.canUndo }),
      item('Redo', () => e?.redo(), { hint: 'Shift+Mod+Z', disabled: off || !e.canRedo }),
      sep,
      item('Copy step', () => e?.copyStep(), { disabled: off || !e.hasStep || !e.hasNotation }),
      item('Reset step motion', () => e?.resetMotion(), { disabled: off || !e.canResetMotion }),
      sep,
      item('Reset to shipped model', () => e?.reset(), { disabled: off || !e.canReset }),
    ],
  };

  const panel = (id: PanelId): MenuItem => {
    const p = PANELS.find((x) => x.id === id)!;
    return item(p.title, () => c.togglePanel(id), { checked: c.layout.shown[id] });
  };
  const offered = (ids: PanelId[]) => ids.filter((id) => c.offered.includes(id)).map(panel);
  const view: Menu = {
    id: 'view',
    label: 'View',
    items: [
      { kind: 'label', label: 'Panels' },
      ...offered(['preview', 'sheet', 'notation', 'inspector', 'timeline']),
      sep,
      ...offered(['typescript', 'model']),
      ...(c.offered.includes('sequence') ? [sep, { kind: 'label', label: 'Gallery' } as MenuItem, ...offered(['sequence', 'moods', 'models', 'matrix', 'sizes'])] : []),
      sep,
      item('Focus preview', c.focusPreview),
      item('Reset layout', c.resetLayout),
    ],
  };

  const play: Menu = {
    id: 'play',
    // Named apart from the toolbar's Play button and the timeline's, so each control has a name of its own.
    label: 'Playback',
    items: [
      item(c.playing ? 'Pause the folds' : 'Play the folds', c.play, { hint: 'Space', disabled: !c.canPlay }),
      item('Restart', c.restart, { hint: 'Home', disabled: !c.canPlay }),
      sep,
      item('Back a fold', c.stepBack, { hint: '[', disabled: !c.canStepBack }),
      item('Next fold', c.stepNext, { hint: ']', disabled: !c.canStepNext }),
      item('Flat', c.flat, { disabled: !c.canPlay }),
      item('Folded', c.folded, { disabled: !c.canPlay }),
      sep,
      item('Play the mood cycle', c.toggleCycle, { checked: c.cycling }),
    ],
  };

  return [file, edit, view, play];
}

/** The index of the next enabled item from `from` in direction `dir`, wrapping; -1 when none can be chosen. */
export function nextEnabled(items: readonly MenuItem[], from: number, dir: 1 | -1): number {
  const n = items.length;
  for (let step = 1; step <= n; step++) {
    const i = (((from + dir * step) % n) + n) % n;
    const it = items[i]!;
    if (it.kind === 'item' && !it.disabled) return i;
  }
  return -1;
}

/** A shortcut hint as shown: `Mod` is ⌘ on a Mac and Ctrl elsewhere. */
export function formatHint(hint: string, mac: boolean): string {
  return hint
    .split('+')
    .map((k) => (k === 'Mod' ? (mac ? '⌘' : 'Ctrl') : k === 'Shift' ? (mac ? '⇧' : 'Shift') : k))
    .join(mac ? '' : '+');
}
