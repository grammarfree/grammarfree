import { useEffect, useState } from 'preact/hooks';
import { loadLayout, saveLayout, type Layout } from './layout';

/** The panel layout, kept in this browser so it is as you left it. */
export function useLayout(): [Layout, (update: (l: Layout) => Layout) => void] {
  const [layout, set] = useState(loadLayout);
  useEffect(() => saveLayout(layout), [layout]);
  return [layout, (update) => set(update)];
}
