/*
  The lab's application frame: menu bar, toolbar, docked panels and a status bar, filling the
  window. Panels sit in four docks (left, centre, right, bottom); a dock with several panels
  showing offers them as tabs, and the splitters between docks drag or move with the arrow keys.
  The page itself never scrolls: a panel that has more than fits scrolls inside its own frame.
*/

import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { bringToFront, clampSize, frontOf, resize, titleOf, toggle, visibleIn, type Dock, type Layout, type PanelId } from './layout';
import { MenuBar } from './MenuBar';
import type { Menu } from './menus';
import { Icon } from '../icons';

export interface PanelView {
  id: PanelId;
  body: ComponentChildren;
}

interface Props {
  menus: Menu[];
  toolbar: ComponentChildren;
  status: ComponentChildren;
  layout: Layout;
  setLayout: (update: (l: Layout) => Layout) => void;
  panels: PanelView[];
}

type Side = 'left' | 'right' | 'bottom';

function Splitter({ side, value, sign, onChange }: { side: Side; value: number; sign: 1 | -1; onChange: (px: number) => void }) {
  const from = useRef<{ at: number; value: number } | null>(null);
  const vertical = side !== 'bottom';
  const pos = (e: { clientX: number; clientY: number }) => (vertical ? e.clientX : e.clientY);
  return (
    <div
      class="app-split"
      data-side={side}
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={`Resize the ${side} panels`}
      aria-valuenow={value}
      aria-valuemin={side === 'left' ? 220 : side === 'right' ? 240 : 120}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { at: pos(e), value };
      }}
      onPointerMove={(e) => {
        if (from.current) onChange(from.current.value + sign * (pos(e) - from.current.at));
      }}
      onPointerUp={() => (from.current = null)}
      onPointerCancel={() => (from.current = null)}
      onKeyDown={(e) => {
        const grow = vertical ? { ArrowRight: 1, ArrowLeft: -1 }[e.key] : { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (grow === undefined) return;
        e.preventDefault();
        onChange(value + sign * grow * (e.shiftKey ? 64 : 16));
      }}
    />
  );
}

export function Shell({ menus, toolbar, status, layout, setLayout, panels }: Props) {
  const offered = panels.map((p) => p.id);
  const body = (id: PanelId | null) => panels.find((p) => p.id === id)?.body;

  const docks = (['left', 'center', 'right', 'bottom'] as Dock[]).map((d) => ({ dock: d, shown: visibleIn(layout, d, offered), front: frontOf(layout, d, offered) }));
  const get = (d: Dock) => docks.find((x) => x.dock === d)!;
  const has = (d: Dock) => get(d).shown.length > 0;
  const rowDocks = (['left', 'center', 'right'] as Dock[]).filter(has);
  // One dock in the row soaks up the slack: the centre if showing, else the last one.
  const elastic: Dock | null = has('center') ? 'center' : (rowDocks[rowDocks.length - 1] ?? null);

  const frame = (d: Dock) => {
    const { shown, front } = get(d);
    return (
      <section class="dock" data-dock={d} aria-label={d === 'center' ? 'Views' : `${d} panels`}>
        <div class="dock-head" role={shown.length > 1 ? 'tablist' : undefined}>
          {shown.map((id) =>
            shown.length > 1 ? (
              <button key={id} type="button" role="tab" class="dock-tab" aria-selected={id === front} data-testid={`tab-${id}`} onClick={() => setLayout((l) => bringToFront(l, id))}>
                {titleOf(id)}
              </button>
            ) : (
              <h2 key={id} class="dock-title">{titleOf(id)}</h2>
            ),
          )}
          {front && d !== 'center' && (
            <button type="button" class="dock-close" aria-label={`Hide ${titleOf(front)}`} title={`Hide ${titleOf(front)} (View menu brings it back)`} onClick={() => setLayout((l) => toggle(l, front, false))}>
              <Icon name="x" />
            </button>
          )}
        </div>
        <div class="dock-body" role={shown.length > 1 ? 'tabpanel' : undefined} data-panel={front ?? undefined}>
          {body(front)}
        </div>
      </section>
    );
  };

  // A splitter sits between two neighbours in the row and resizes the one that is not the elastic one.
  const split = (a: Dock, b: Dock) => {
    const target: Dock = elastic === a ? b : a;
    if (target === 'center') return null;
    const side = target as Side;
    return <Splitter key={`${a}-${b}`} side={side} value={layout.size[side]} sign={elastic === a ? -1 : 1} onChange={(px) => setLayout((l) => resize(l, side, px))} />;
  };

  const row: ComponentChildren[] = [];
  rowDocks.forEach((d, i) => {
    if (i > 0) row.push(split(rowDocks[i - 1]!, d));
    row.push(<div key={d} class="app-slot" data-elastic={elastic === d || undefined} style={elastic === d ? undefined : { width: `${layout.size[d as Side]}px` }}>{frame(d)}</div>);
  });

  const nothing = !rowDocks.length && !has('bottom');

  return (
    <div class="app" data-testid="app">
      <div class="app-top">
        <MenuBar menus={menus} />
        <a class="app-name" href="/" title="Back to the grammarfree site">grammarfree · Buddy lab</a>
      </div>
      <div class="app-toolbar" role="toolbar" aria-label="Lab tools">
        {toolbar}
      </div>
      <div class="app-main">
        {nothing && <p class="app-empty">Every panel is hidden. Open the View menu to bring some back.</p>}
        {rowDocks.length > 0 && <div class="app-row">{row}</div>}
        {rowDocks.length > 0 && has('bottom') && <Splitter side="bottom" value={layout.size.bottom} sign={-1} onChange={(px) => setLayout((l) => ({ ...l, size: { ...l.size, bottom: clampSize('bottom', px) } }))} />}
        {has('bottom') && <div class="app-bottom" data-elastic={!rowDocks.length || undefined} style={rowDocks.length ? { height: `${layout.size.bottom}px` } : undefined}>{frame('bottom')}</div>}
      </div>
      <div class="app-status" role="status">
        {status}
      </div>
    </div>
  );
}
