/*
  The crease editor: the paper as it lies before the selected crease, with the
  crease drawn on it and three handles to drag (the two ends of the line and the
  side that moves), a map of the whole crease pattern on the unfolded sheet, the
  list of creases and the selected crease's settings. Creases are written where the
  paper lies at that moment, so the canvas shows exactly that.
*/

import { useRef } from 'preact/hooks';
import { Button, Segmented } from '../../ui/components';
import { buildDef, render, SHEET, type Crease, type PoseDef, type V2 } from '../../ui/buddy/origami';
import { moveItem, NEW_CREASE, roundTo, snap } from './draft';
import { Icon } from '../icons';
import { Check, dragger, Num, Row, Slider } from './fields';

const VIEW = [-0.08, -0.08, 1.16] as const;
const FLAT = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 } as const;
const toUnit = (x: number) => (x - SHEET.x) / SHEET.size;
const path = (pts: readonly V2[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${roundTo(x, 4)} ${roundTo(y, 4)}`).join('') + 'Z';

/** The paper laid out as it lies after the first `k` creases, top-down, as polygons in the 0..1 square. */
export function lyingBefore(def: PoseDef, k: number): V2[][] {
  try {
    const folded = buildDef({ ...def, creases: def.creases.slice(0, k), sculpt: undefined, view: FLAT, pad: 1 });
    return render(folded, folded.steps.map((s) => s.angle), 0).map((p) => p.points.map(([x, y]) => [toUnit(x), toUnit(y)] as V2));
  } catch {
    return [[[0, 0], [1, 0], [1, 1], [0, 1]]];
  }
}

/** Each crease as a segment on the unfolded sheet, for the map. The soft lines a roll adds beside its crease are left out. */
function unfolded(def: PoseDef): ([V2, V2] | null)[] {
  try {
    return buildDef(def).steps.filter((s) => !s.soft).map((s) => [[toUnit(s.a[0]), toUnit(s.a[1])], [toUnit(s.b[0]), toUnit(s.b[1])]] as [V2, V2]);
  } catch {
    return def.creases.map(() => null);
  }
}

const dash = (angle: number) => (Math.abs(angle) >= 179.5 ? undefined : angle > 0 ? '0.03 0.02' : '0.05 0.015 0.008 0.015');

export function CreaseEditor({ def, set, sel, setSel }: { def: PoseDef; set: (d: PoseDef, fresh?: boolean) => void; sel: number; setSel: (i: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const creases = def.creases;
  const k = Math.min(sel, creases.length - 1);
  const c = creases[k];
  const pieces = lyingBefore(def, Math.max(0, k));
  const targets = pieces.flat();
  const segs = unfolded(def);

  const edit = (patch: Partial<Crease> | ((c: Crease) => Crease), fresh = true) =>
    set({ ...def, creases: creases.map((x, i) => (i === k ? (typeof patch === 'function' ? patch(x) : { ...x, ...patch }) : x)) }, fresh);
  const put = (i: number, next: readonly Crease[], select = i) => {
    set({ ...def, creases: next });
    setSel(select);
  };

  const handle = (field: 'from' | 'to' | 'toward') =>
    dragger(() => svg.current, VIEW, {
      start: () => setSel(k),
      move: (p, e) => edit({ [field]: snap(p, targets, 0.025, e.shiftKey ? 1 / 16 : 0) }, false),
    });
  const nudge = (field: 'from' | 'to' | 'toward') => (e: KeyboardEvent) => {
    const d = e.shiftKey ? 0.05 : 0.01;
    const by: Record<string, V2> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    const v = by[e.key];
    if (!v || !c) return;
    e.preventDefault();
    const p = c[field];
    edit({ [field]: [roundTo(Math.min(1, Math.max(0, p[0] + v[0]))), roundTo(Math.min(1, Math.max(0, p[1] + v[1])))] }, false);
  };

  const add = () => {
    const at = creases.length ? k + 1 : 0;
    put(at, [...creases.slice(0, at), { ...NEW_CREASE }, ...creases.slice(at)]);
  };

  const mid = c ? ([(c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2] as V2) : [0, 0];
  const ext = (a: V2, b: V2): [V2, V2] => {
    const d = [(b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1), (b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1)];
    return [[a[0] - d[0]! * 1.5, a[1] - d[1]! * 1.5], [b[0] + d[0]! * 1.5, b[1] + d[1]! * 1.5]];
  };

  return (
    <div class="ed-split" data-testid="crease-editor">
      <div class="ed-canvas-col">
        <p class="lab-label">{creases.length ? `Paper before crease ${k + 1}` : 'The sheet'}</p>
        <svg ref={svg} class="ed-canvas" viewBox={`${VIEW[0]} ${VIEW[1]} ${VIEW[2]} ${VIEW[2]}`} role="group" aria-label="Crease canvas. Drag a handle, or focus it and use the arrow keys.">
          <defs>
            <clipPath id="ed-clip"><path d="M0 0H1V1H0Z" /></clipPath>
          </defs>
          <path d="M-0.02 -0.02H1.02V1.02H-0.02Z" class="ed-grid-back" />
          {[0.25, 0.5, 0.75].flatMap((t) => [<path key={`h${t}`} d={`M0 ${t}H1`} class="ed-grid" />, <path key={`v${t}`} d={`M${t} 0V1`} class="ed-grid" />])}
          {pieces.map((poly, i) => (
            <path key={i} d={path(poly)} class="ed-paper" />
          ))}
          {c && (
            <g>
              <path d={`M${ext(c.from, c.to)[0].join(' ')}L${ext(c.from, c.to)[1].join(' ')}`} class="ed-line-ghost" clip-path="url(#ed-clip)" />
              <path d={`M${c.from.join(' ')}L${c.to.join(' ')}`} class="ed-line" data-fold={c.angle > 0 ? 'valley' : 'mountain'} stroke-dasharray={dash(c.angle)} />
              <path d={`M${mid.join(' ')}L${c.toward.join(' ')}`} class="ed-arrow" />
              <circle cx={c.toward[0]} cy={c.toward[1]} r="0.05" class="ed-toward-ring" />
              <circle cx={c.toward[0]} cy={c.toward[1]} r="0.04" class="ed-handle ed-handle-toward" tabIndex={0} role="slider" aria-label="Moving side" data-handle="toward" onKeyDown={nudge('toward')} {...handle('toward')} />
              <circle cx={c.from[0]} cy={c.from[1]} r="0.026" class="ed-handle" tabIndex={0} role="slider" aria-label="Crease start" data-handle="from" onKeyDown={nudge('from')} {...handle('from')} />
              <circle cx={c.to[0]} cy={c.to[1]} r="0.026" class="ed-handle" tabIndex={0} role="slider" aria-label="Crease end" data-handle="to" onKeyDown={nudge('to')} {...handle('to')} />
            </g>
          )}
        </svg>
        <p class="lab-sub ed-hint">Drag the dots. The ringed one is the side that moves. Hold Shift to snap to a sixteenth; corners and edges snap by themselves.</p>

        <p class="lab-label">Crease map on the unfolded sheet</p>
        <svg class="ed-canvas ed-map" viewBox="-0.05 -0.05 1.1 1.1" role="group" aria-label="Crease map">
          <path d="M0 0H1V1H0Z" class="ed-paper" />
          {segs.map((s, i) =>
            s ? (
              <g key={i} class="ed-map-crease" data-selected={i === k} onClick={() => setSel(i)}>
                <path d={`M${s[0].join(' ')}L${s[1].join(' ')}`} class="ed-hit" />
                <path d={`M${s[0].join(' ')}L${s[1].join(' ')}`} class="ed-line" data-fold={creases[i]!.angle > 0 ? 'valley' : 'mountain'} stroke-dasharray={dash(creases[i]!.angle)} />
                <text x={(s[0][0] + s[1][0]) / 2} y={(s[0][1] + s[1][1]) / 2} class="ed-map-n">{i + 1}</text>
              </g>
            ) : null,
          )}
        </svg>
      </div>

      <div class="ed-side">
        <div class="ed-listhead">
          <span class="lab-label">Creases · {creases.length}</span>
          <Button size="sm" variant="primary" onClick={add}>Add crease</Button>
        </div>
        <ol class="ed-list" aria-label="Creases">
          {creases.map((x, i) => (
            <li key={i} data-selected={i === k}>
              <button type="button" class="ed-item" aria-current={i === k} onClick={() => setSel(i)}>
                <span class="ed-n">{i + 1}</span>
                <span class="ed-item-text">{x.note || `${x.angle > 0 ? 'Valley' : 'Mountain'} ${Math.abs(x.angle)}°`}</span>
                {x.with && <span class="ed-badge">with</span>}
                <span class="ed-angle">{x.angle}°</span>
              </button>
              <span class="ed-item-tools">
                <Button size="sm" icon aria-label={`Move crease ${i + 1} up`} disabled={i === 0} onClick={() => put(i, moveItem(creases, i, i - 1), i - 1)}><Icon name="chevron-up" /></Button>
                <Button size="sm" icon aria-label={`Move crease ${i + 1} down`} disabled={i === creases.length - 1} onClick={() => put(i, moveItem(creases, i, i + 1), i + 1)}><Icon name="chevron-down" /></Button>
                <Button size="sm" icon aria-label={`Duplicate crease ${i + 1}`} onClick={() => put(i + 1, [...creases.slice(0, i + 1), { ...x, with: false }, ...creases.slice(i + 1)])}><Icon name="copy" /></Button>
                <Button size="sm" icon aria-label={`Delete crease ${i + 1}`} onClick={() => put(Math.max(0, i - 1), creases.filter((_, j) => j !== i), Math.max(0, i - 1))}><Icon name="trash" /></Button>
              </span>
            </li>
          ))}
          {!creases.length && <li class="ed-empty">No creases yet: the sheet stays flat. Add one.</li>}
        </ol>

        {c && (
          <div class="ed-form" aria-label={`Crease ${k + 1}`}>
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
            <Row label="Points">
              {(['from', 'to', 'toward'] as const).map((f) => (
                <div key={f} class="ed-pair">
                  <span>{f === 'toward' ? 'moves' : f}</span>
                  <Num label={`${f} x`} value={c[f][0]} min={0} max={1} onChange={(x) => edit({ [f]: [x, c[f][1]] }, false)} />
                  <Num label={`${f} y`} value={c[f][1]} min={0} max={1} onChange={(y) => edit({ [f]: [c[f][0], y] }, false)} />
                </div>
              ))}
              <Button size="sm" onClick={() => edit({ from: c.to, to: c.from })}>Swap ends</Button>
              <Button size="sm" onClick={() => edit({ toward: [roundTo(2 * mid[0] - c.toward[0]), roundTo(2 * mid[1] - c.toward[1])] })}>Other side</Button>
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
    </div>
  );
}
