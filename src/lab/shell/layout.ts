/*
  Where the lab's panels sit and which are showing. Pure data and helpers, so the View menu, the
  docks and the saved layout all read one model. Panels live in four docks: left, centre, right
  and bottom. A dock with two or more panels showing offers them as tabs.
*/

export const DOCKS = ['left', 'center', 'right', 'bottom'] as const;
export type Dock = (typeof DOCKS)[number];

export const PANELS = [
  { id: 'preview', title: 'Preview', dock: 'center' },
  { id: 'sequence', title: 'Sequence', dock: 'center' },
  { id: 'moods', title: 'Moods', dock: 'center' },
  { id: 'models', title: 'Models', dock: 'center' },
  { id: 'matrix', title: 'Moods × models', dock: 'center' },
  { id: 'sizes', title: 'Sizes', dock: 'center' },
  { id: 'sheet', title: 'Sheet', dock: 'left' },
  { id: 'notation', title: 'Notation', dock: 'left' },
  { id: 'typescript', title: 'TypeScript', dock: 'left' },
  { id: 'inspector', title: 'Inspector', dock: 'right' },
  { id: 'model', title: 'Model', dock: 'right' },
  { id: 'timeline', title: 'Timeline', dock: 'bottom' },
] as const;

export type PanelId = (typeof PANELS)[number]['id'];

export const dockOf = (id: PanelId): Dock => PANELS.find((p) => p.id === id)!.dock;
export const titleOf = (id: PanelId): string => PANELS.find((p) => p.id === id)!.title;

export interface Layout {
  shown: Record<PanelId, boolean>;
  /** The tab in front in each dock. */
  tab: Partial<Record<Dock, PanelId>>;
  /** Pixels: the left and right docks' widths and the bottom dock's height. */
  size: { left: number; right: number; bottom: number };
}

export const LIMITS = {
  left: [220, 720],
  right: [240, 640],
  bottom: [120, 560],
} as const;

export function defaultLayout(): Layout {
  const shown = Object.fromEntries(PANELS.map((p) => [p.id, false])) as Record<PanelId, boolean>;
  for (const id of ['preview', 'sequence', 'moods', 'models', 'matrix', 'sizes', 'sheet', 'notation', 'inspector', 'timeline'] as const) shown[id] = true;
  return { shown, tab: {}, size: { left: 380, right: 320, bottom: 268 } };
}

/** The panels showing in `dock`, in their fixed order, limited to the ones this workspace offers. */
export function visibleIn(layout: Layout, dock: Dock, offered: readonly PanelId[]): PanelId[] {
  return PANELS.filter((p) => p.dock === dock && layout.shown[p.id] && offered.includes(p.id)).map((p) => p.id);
}

/** The tab in front in `dock`: the remembered one if it is showing, else the first showing. */
export function frontOf(layout: Layout, dock: Dock, offered: readonly PanelId[]): PanelId | null {
  const list = visibleIn(layout, dock, offered);
  const want = layout.tab[dock];
  return want && list.includes(want) ? want : (list[0] ?? null);
}

/** Show or hide a panel. Showing one also brings it to the front of its dock. */
export function toggle(layout: Layout, id: PanelId, on = !layout.shown[id]): Layout {
  return { ...layout, shown: { ...layout.shown, [id]: on }, tab: on ? { ...layout.tab, [dockOf(id)]: id } : layout.tab };
}

export function bringToFront(layout: Layout, id: PanelId): Layout {
  return { ...layout, tab: { ...layout.tab, [dockOf(id)]: id } };
}

/** Hide everything except the preview. */
export function focusPreview(layout: Layout): Layout {
  const shown = Object.fromEntries(PANELS.map((p) => [p.id, p.id === 'preview'])) as Record<PanelId, boolean>;
  return { ...layout, shown, tab: { center: 'preview' } };
}

export function clampSize(side: 'left' | 'right' | 'bottom', px: number): number {
  const [lo, hi] = LIMITS[side];
  return Math.round(Math.min(hi, Math.max(lo, px)));
}

export function resize(layout: Layout, side: 'left' | 'right' | 'bottom', px: number): Layout {
  return { ...layout, size: { ...layout.size, [side]: clampSize(side, px) } };
}

// ---- Saved in this browser --------------------------------------------------------------------

const STORE = 'gf-lab-layout-v1';

/** Reads a saved layout, tolerating anything: unknown panels are dropped, missing ones take their default. */
export function parseLayout(raw: unknown): Layout {
  const base = defaultLayout();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as { shown?: Record<string, unknown>; tab?: Record<string, unknown>; size?: Record<string, unknown> };
  for (const p of PANELS) if (typeof r.shown?.[p.id] === 'boolean') base.shown[p.id] = r.shown[p.id] as boolean;
  for (const d of DOCKS) {
    const t = r.tab?.[d];
    if (typeof t === 'string' && PANELS.some((p) => p.id === t && p.dock === d)) base.tab[d] = t as PanelId;
  }
  for (const side of ['left', 'right', 'bottom'] as const) {
    const n = r.size?.[side];
    if (typeof n === 'number' && Number.isFinite(n)) base.size[side] = clampSize(side, n);
  }
  return base;
}

export function loadLayout(): Layout {
  try {
    return parseLayout(JSON.parse(localStorage.getItem(STORE) ?? 'null'));
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(STORE, JSON.stringify(layout));
  } catch {
    // Storage blocked: the layout lasts for this visit.
  }
}
