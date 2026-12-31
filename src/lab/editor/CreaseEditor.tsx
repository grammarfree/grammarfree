/*
  The crease editor, in two parts. The sheet draws the paper with every crease on it and three handles
  on the selected one to drag: the two ends of the line and the side that moves. It shows the
  unfolded square, or the paper as it lies when that crease is folded, which is how a crease is written
  (`Crease` in origami.ts); a drag on either writes the same numbers. The form lists the creases
  in order and sets what a drag can't: the angle, what folds together, the note.
*/

import { useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from '../icons';
import { Button, Segmented } from '../../ui/components';
import type { Crease, PoseDef, V2 } from '../../ui/buddy/origami';
import { clamp01, moveItem, NEW_CREASE, otherSide, roundTo, snap } from './draft';
import { arrowStep, Check, dragger, Num, Row, Slider, useRowFocus } from './fields';
import { frameOf, lyingAfter, patternAfter, SAME, type Frame } from './sheet';

const VIEW = [-0.08, -0.08, 1.16] as const;
const path = (pts: readonly V2[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${roundTo(x)} ${roundTo(y)}`).join('') + 'Z';
const line = (a: V2, b: V2) => `M${roundTo(a[0])} ${roundTo(a[1])}L${roundTo(b[0])} ${roundTo(b[1])}`;
const dash = (angle: number) => (Math.abs(angle) >= 179.5 ? undefined : angle > 0 ? '0.03 0.02' : '0.05 0.015 0.008 0.015');
const foldOf = (c: Crease) => (c.angle > 0 ? 'valley' : 'mountain');

/** The line through `a` and `b`, carried on past the sheet both ways. */
function extended(a: V2, b: V2): [V2, V2] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d: V2 = [((b[0] - a[0]) / l) * 1.5, ((b[1] - a[1]) / l) * 1.5];
  return [[a[0] - d[0], a[1] - d[1]], [b[0] + d[0], b[1] + d[1]]];
}

interface Props {
  def: PoseDef;
  set: (d: PoseDef, fresh?: boolean) => void;
  sel: number;
  setSel: (i: number) => void;
}

const patched = (def: PoseDef, k: number, patch: Partial<Crease>): PoseDef => ({ ...def, creases: def.creases.map((x, i) => (i === k ? { ...x, ...patch } : x)) });

const HANDLES = [
  { field: 'toward', label: 'Moving side', r: 0.04 },
  { field: 'from', label: 'Crease start', r: 0.026 },
  { field: 'to', label: 'Crease end', r: 0.026 },
] as const;

export function CreaseSheet({ def, set, sel, setSel }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [lies, setLies] = useState(false);
  const { creases } = def;
  const k = Math.min(sel, creases.length - 1);
  const c = creases[k];

  const sheet = useMemo(
    () => ({
      paper: lies ? lyingAfter(def, Math.max(0, k)) : patternAfter(def, creases.length),
      corners: (lies ? lyingAfter : patternAfter)(def, Math.max(0, k)).flat(),
      frames: lies ? [] : creases.map((_, i) => frameOf(def, i)),
    }),
    [def, k, lies],
  );
  // A drag can pass through a place where the crease folds nothing. Keep the last frame that worked, so the handles stay put.
  const last = useRef<{ k: number; frame: Frame } | null>(null);
  const found = sheet.frames[k];
  if (found) last.current = { k, frame: found };
  const frame = lies ? SAME : (found ?? (last.current?.k === k ? last.current.frame : SAME));

  const put = (field: 'from' | 'to' | 'toward', at: V2) => {
    const [x, y] = frame.toLying(at);
    set(patched(def, k, { [field]: [roundTo(clamp01(x)), roundTo(clamp01(y))] }), false);
  };

  return (
    <div class="ed-canvas-col" data-testid="crease-editor">
      <Segmented
        label="Paper shown"
        value={lies ? 'lies' : 'sheet'}
        options={[{ value: 'sheet', label: 'Unfolded' }, { value: 'lies', label: 'As it lies' }]}
        onChange={(v) => setLies(v === 'lies')}
      />
      <svg ref={svg} class="ed-canvas" viewBox={`${VIEW[0]} ${VIEW[1]} ${VIEW[2]} ${VIEW[2]}`} role="group" aria-label="Crease canvas. Drag a handle, or focus it and use the arrow keys.">
        <defs>
          <clipPath id="ed-clip"><path d="M0 0H1V1H0Z" /></clipPath>
        </defs>
        <path d="M-0.02 -0.02H1.02V1.02H-0.02Z" class="ed-grid-back" />
        {[0.25, 0.5, 0.75].flatMap((t) => [<path key={`h${t}`} d={`M0 ${t}H1`} class="ed-grid" />, <path key={`v${t}`} d={`M${t} 0V1`} class="ed-grid" />])}
        {sheet.paper.map((poly, i) => (
          <path key={i} d={path(poly)} class="ed-paper" />
        ))}
        {creases.map((x, i) => {
          const f = sheet.frames[i];
          if (i === k || !f) return null;
          const [a, b] = [f.toSheet(x.from), f.toSheet(x.to)];
          return (
            <g key={`c${i}`} class="ed-map-crease" data-crease={i + 1} onClick={() => setSel(i)}>
              <path d={line(a, b)} class="ed-hit" />
              <path d={line(a, b)} class="ed-line ed-line-rest" data-fold={foldOf(x)} stroke-dasharray={dash(x.angle)} />
              <text x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2} class="ed-map-n">{i + 1}</text>
            </g>
          );
        })}
        {c && (() => {
          const at = { from: frame.toSheet(c.from), to: frame.toSheet(c.to), toward: frame.toSheet(c.toward) };
          const mid: V2 = [(at.from[0] + at.to[0]) / 2, (at.from[1] + at.to[1]) / 2];
          return (
            <g key="selected">
              <path d={line(...extended(at.from, at.to))} class="ed-line-ghost" clip-path="url(#ed-clip)" />
              <path d={line(at.from, at.to)} class="ed-line" data-fold={foldOf(c)} stroke-dasharray={dash(c.angle)} />
              <path d={line(mid, at.toward)} class="ed-arrow" />
              <circle cx={at.toward[0]} cy={at.toward[1]} r="0.05" class="ed-toward-ring" />
              {HANDLES.map(({ field, label, r }) => (
                <circle
                  key={field}
                  cx={at[field][0]}
                  cy={at[field][1]}
                  r={r}
                  class={`ed-handle ${field === 'toward' ? 'ed-handle-toward' : ''}`}
                  tabindex={0}
                  role="slider"
                  aria-label={label}
                  aria-valuenow={roundTo(at[field][0], 3)}
                  aria-valuemin={0}
                  aria-valuemax={1}
                  aria-valuetext={`${roundTo(at[field][0], 3)} across, ${roundTo(at[field][1], 3)} down`}
                  data-handle={field}
                  onKeyDown={(e) => {
                    const to = arrowStep(e, at[field]);
                    if (to) put(field, to);
                  }}
                  {...dragger(() => svg.current, VIEW, {
                    start: () => setSel(k),
                    move: (p, e) => put(field, snap(p, sheet.corners, 0.025, e.shiftKey ? 1 / 16 : 0)),
                  })}
                />
              ))}
            </g>
          );
        })()}
      </svg>
      <p class="lab-sub ed-hint">Drag the dots; the large one is the side that moves. They snap to corners, and to sixteenths with Shift. Arrow keys nudge a focused dot.</p>
    </div>
  );
}

export function CreaseForm({ def, set, sel, setSel }: Props) {
  const { list, focusRow } = useRowFocus();
  const { creases } = def;
  const k = Math.min(sel, creases.length - 1);
  const c = creases[k];
  const edit = (patch: Partial<Crease>, fresh = true) => set(patched(def, k, patch), fresh);
  const put = (next: readonly Crease[], select: number, tool = 'item') => {
    set({ ...def, creases: next });
    setSel(Math.max(0, select));
    focusRow(select, tool);
  };
  const at = creases.length ? k + 1 : 0;

  return (
    <div class="ed-side" data-testid="crease-form">
      <div class="ed-listhead">
        <span class="lab-label">Creases ({creases.length})</span>
        <Button size="sm" variant="primary" onClick={() => put([...creases.slice(0, at), { ...NEW_CREASE }, ...creases.slice(at)], at)}>Add crease</Button>
      </div>
      <ol class="ed-list" aria-label="Creases" ref={list}>
        {creases.map((x, i) => (
          <li key={i} data-selected={i === k} data-row={i}>
            <button type="button" class="ed-item" data-tool="item" aria-current={i === k} onClick={() => setSel(i)}>
              <span class="ed-n">{i + 1}</span>
              <span class="ed-item-text">{x.note || `${x.angle > 0 ? 'Valley' : 'Mountain'} ${Math.abs(x.angle)}°`}</span>
              {x.with && i > 0 && <span class="ed-badge">with</span>}
            </button>
            <span class="ed-item-tools">
              <Button size="sm" icon data-tool="up" aria-label={`Move crease ${i + 1} up`} disabled={i === 0} onClick={() => put(moveItem(creases, i, i - 1), i - 1, 'up')}><Icon name="chevron-up" /></Button>
              <Button size="sm" icon data-tool="down" aria-label={`Move crease ${i + 1} down`} disabled={i === creases.length - 1} onClick={() => put(moveItem(creases, i, i + 1), i + 1, 'down')}><Icon name="chevron-down" /></Button>
              <Button size="sm" icon aria-label={`Duplicate crease ${i + 1}`} title="Duplicate" onClick={() => put([...creases.slice(0, i + 1), { ...x, with: undefined }, ...creases.slice(i + 1)], i + 1)}><Icon name="copy" /></Button>
              <Button size="sm" icon aria-label={`Delete crease ${i + 1}`} onClick={() => put(creases.filter((_, j) => j !== i), i - 1)}><Icon name="trash" /></Button>
            </span>
          </li>
        ))}
        {!creases.length && <li class="ed-empty">No creases yet: the sheet stays flat. Add one.</li>}
      </ol>

      {c && (
        <div class="ed-form" role="group" aria-label={`Crease ${k + 1}`}>
          <Row label="Angle">
            <Slider label="Angle in degrees" value={c.angle} min={-180} max={180} onChange={(angle) => edit({ angle }, false)} />
            <div class="lab-row">
              <Button size="sm" onClick={() => edit({ angle: 180 })}>Valley flat</Button>
              <Button size="sm" onClick={() => edit({ angle: -180 })}>Mountain flat</Button>
              <Button size="sm" onClick={() => edit({ angle: 0 })}>Open</Button>
            </div>
          </Row>
          <Row label="Paper">
            <Check label="Bends as it folds" checked={c.roll !== undefined} disabled={c.only !== undefined || !!c.within} onChange={(v) => edit({ roll: v ? 0.4 : undefined })} />
            {c.roll !== undefined && <Slider label="Curl left once folded" value={c.roll} min={0} max={0.8} step={0.05} onChange={(roll) => edit({ roll }, false)} />}
          </Row>
          <Row label="Folds">
            <Check label="With the crease before it" checked={!!c.with} disabled={k === 0} onChange={(v) => edit({ with: v || undefined })} />
            {typeof c.only === 'object' ? (
              <>
                <span class="lab-sub">Only the layers in a region of {c.only.length} points, kept as written.</span>
                <Button size="sm" onClick={() => edit({ only: undefined })}>Fold every layer</Button>
              </>
            ) : (
              <Segmented
                label="Only"
                value={c.only ?? 'both'}
                options={[{ value: 'both', label: 'Both halves' }, { value: 'left', label: 'Left only' }, { value: 'right', label: 'Right only' }]}
                onChange={(v) => edit({ only: v === 'both' ? undefined : v })}
              />
            )}
          </Row>
          <Row label="Points as it lies">
            {(['from', 'to', 'toward'] as const).map((f) => (
              <div key={f} class="ed-pair">
                <span>{f}</span>
                <Num label={`${f} x`} value={c[f][0]} min={0} max={1} onChange={(x) => edit({ [f]: [x, c[f][1]] }, false)} />
                <Num label={`${f} y`} value={c[f][1]} min={0} max={1} onChange={(y) => edit({ [f]: [c[f][0], y] }, false)} />
              </div>
            ))}
            <Button size="sm" onClick={() => edit({ from: c.to, to: c.from })}>Swap ends</Button>
            <Button size="sm" onClick={() => edit({ toward: otherSide(c) })}>Other side</Button>
          </Row>
          <Row label="Note">
            <input class="ed-text" type="text" aria-label="Step note" placeholder="Fold the wings up" value={c.note ?? ''} onInput={(e) => edit({ note: (e.currentTarget as HTMLInputElement).value || undefined }, false)} />
          </Row>
          {c.within && (
            <Row label="Within">
              <span class="lab-sub">Limited to a region ({c.within.length} points), kept as written.</span>
              <Button size="sm" onClick={() => edit({ within: undefined })}>Remove region</Button>
            </Row>
          )}
        </div>
      )}
    </div>
  );
}
