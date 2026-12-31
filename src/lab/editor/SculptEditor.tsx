/*
  The sculpture editor: the flat sheet cut into its panels with every named vertex
  on it (drag one to move it; the panels follow), the list of steps, and the
  selected step's settings: note, view, and its ops. A fold op turns a set of
  vertices about a line through two others; a shape op slides vertices to places in
  3D. "Pick" lets you click vertices on the sheet to fill a list.
*/

import { Icon } from '../icons';
import { useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/components';
import type { PoseDef, V2 } from '../../ui/buddy/origami';
import type { SculptDef, SculptOp, SculptShape, SculptStep } from '../../ui/buddy/sculpt';
import { isShape, moveItem, roundTo, snap } from './draft';
import { arrowStep, Check, dragger, Num, Row, Slider, useRowFocus } from './fields';

const VIEW = [-0.08, -0.08, 1.16] as const;
const VIEW_KEYS = ['rx', 'ry', 'rz', 'pre', 'x', 'y', 's'] as const;

type Pick = { op: number; field: 'set' | 'axis' | 'to' } | null;

export function SculptEditor({ def, set, sel, setSel }: { def: PoseDef; set: (d: PoseDef, fresh?: boolean) => void; sel: number; setSel: (i: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [pick, setPick] = useState<Pick>(null);
  const { list, focusRow } = useRowFocus();
  const sc = def.sculpt!;
  const k = Math.min(sel, sc.steps.length - 1);
  const step = sc.steps[k];
  const names = Object.keys(sc.verts);

  const write = (next: SculptDef, fresh = true) => set({ ...def, sculpt: next }, fresh);
  const editStep = (patch: Partial<SculptStep>, fresh = true) => write({ ...sc, steps: sc.steps.map((s, i) => (i === k ? { ...s, ...patch } : s)) }, fresh);
  const editOp = (j: number, op: SculptOp | SculptShape, fresh = true) => editStep({ ops: step!.ops.map((o, i) => (i === j ? op : o)) }, fresh);

  const ops = step?.ops ?? [];
  const moving = new Set<string>();
  const axis = new Set<string>();
  for (const op of ops) {
    if (isShape(op)) Object.keys(op.to).forEach((n) => moving.add(n));
    else {
      (op.set as readonly string[]).forEach((n) => moving.add(n));
      op.axis.forEach((n) => axis.add(n));
    }
  }

  const choose = (name: string) => {
    if (!pick || !step) return;
    const op = ops[pick.op];
    if (!op) return;
    if (pick.field === 'to' && isShape(op)) {
      const { [name]: had, ...rest } = op.to;
      editOp(pick.op, { ...op, to: had ? rest : { ...op.to, [name]: [roundTo((sc.verts[name]![0] - 0.5)), roundTo(0.5 - sc.verts[name]![1]), 0] } });
    } else if (!isShape(op) && pick.field === 'set') {
      const list = op.set as readonly string[];
      editOp(pick.op, { ...op, set: list.includes(name) ? list.filter((n) => n !== name) : [...list, name] });
    } else if (!isShape(op) && pick.field === 'axis') {
      const [a, b] = op.axis;
      editOp(pick.op, { ...op, axis: a === name ? [b, b] : b === name ? [a, a] : [b, name] });
    }
  };

  const moveVert = (name: string, to: V2) => write({ ...sc, verts: { ...sc.verts, [name]: to } }, false);
  const dragVert = (name: string) =>
    dragger(() => svg.current, VIEW, {
      move: (p, e) => moveVert(name, snap(p, [], 0, e.shiftKey ? 1 / 16 : 0)),
      click: () => choose(name),
    });
  const nudge = (name: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      return choose(name);
    }
    const to = arrowStep(e, sc.verts[name]!);
    if (to) moveVert(name, to);
  };

  const putStep = (next: SculptStep[], select: number, tool = 'item') => {
    write({ ...sc, steps: next });
    setSel(Math.max(0, select));
    setPick(null);
    focusRow(select, tool);
  };
  const addOp = (kind: 'fold' | 'shape') => {
    const [a = '', b = a] = names;
    editStep({ ops: [...ops, kind === 'fold' ? { set: [], axis: [a, b], angle: 90 } : { to: {} }] });
  };

  const tidy = (list: readonly string[]) =>
    list.length ? list.map((n) => <span key={n} class="ed-chip">{n}</span>) : <span class="lab-sub">none</span>;
  const picking = (op: number, field: NonNullable<Pick>['field']) => pick?.op === op && pick.field === field;
  const pickBtn = (op: number, field: NonNullable<Pick>['field'], label: string) => (
    <Button size="sm" variant={picking(op, field) ? 'primary' : 'quiet'} aria-pressed={picking(op, field)} onClick={() => setPick(picking(op, field) ? null : { op, field })}>
      {picking(op, field) ? 'Done picking' : label}
    </Button>
  );

  return (
    <div class="ed-split" data-testid="sculpt-editor">
      <div class="ed-canvas-col">
        <p class="lab-label">{pick ? 'Click vertices to pick them' : 'Unfolded sheet'}</p>
        <svg ref={svg} class="ed-canvas" viewBox={`${VIEW[0]} ${VIEW[1]} ${VIEW[2]} ${VIEW[2]}`} role="group" aria-label="Sculpture canvas. Drag a vertex, or focus it and use the arrow keys.">
          <path d="M-0.02 -0.02H1.02V1.02H-0.02Z" class="ed-grid-back" />
          {Object.entries(sc.panels).map(([n, loop]) => (
            <path key={n} d={'M' + loop.map((v) => (sc.verts[v] ?? [0, 0]).join(' ')).join('L') + 'Z'} class="ed-paper ed-panel" data-name={n}>
              <title>{n}</title>
            </path>
          ))}
          {ops.map((op, j) =>
            !isShape(op) && sc.verts[op.axis[0]] && sc.verts[op.axis[1]] ? (
              <path key={j} d={`M${sc.verts[op.axis[0]]!.join(' ')}L${sc.verts[op.axis[1]]!.join(' ')}`} class="ed-line" data-fold={op.angle > 0 ? 'valley' : 'mountain'} />
            ) : null,
          )}
          {names.map((n) => {
            const p = sc.verts[n]!;
            const role = axis.has(n) ? 'axis' : moving.has(n) ? 'moving' : 'idle';
            return (
              <g key={n} class="ed-vert" data-role={role}>
                <circle cx={p[0]} cy={p[1]} r="0.022" class="ed-handle" tabindex={0} role="slider" aria-label={`Vertex ${n}`} aria-valuenow={roundTo(p[0], 3)} aria-valuemin={0} aria-valuemax={1} aria-valuetext={`${roundTo(p[0], 3)} across, ${roundTo(p[1], 3)} down`} data-vertex={n} onKeyDown={nudge(n)} {...dragVert(n)} />
                <text x={p[0] + 0.03} y={p[1] - 0.025} class="ed-vert-name">{n}</text>
              </g>
            );
          })}
        </svg>
        <p class="lab-sub ed-hint">Drag a vertex, or nudge a focused one with the arrow keys; Shift snaps to sixteenths. Blue ones move in the selected step, dark ones are its crease.</p>
      </div>

      <div class="ed-side">
        <div class="ed-listhead">
          <span class="lab-label">Steps ({sc.steps.length})</span>
          <Button size="sm" variant="primary" onClick={() => putStep([...sc.steps.slice(0, k + 1), { note: 'New step', ops: [] }, ...sc.steps.slice(k + 1)], k + 1)}>Add step</Button>
        </div>
        <ol class="ed-list" aria-label="Steps" ref={list}>
          {sc.steps.map((s, i) => (
            <li key={i} data-selected={i === k} data-row={i}>
              <button type="button" class="ed-item" data-tool="item" aria-current={i === k} onClick={() => (setSel(i), setPick(null))}>
                <span class="ed-n">{i + 1}</span>
                <span class="ed-item-text">{s.note || 'Untitled step'}</span>
                <span class="ed-angle">{s.ops.length} {s.ops.length === 1 ? 'op' : 'ops'}</span>
              </button>
              <span class="ed-item-tools">
                <Button size="sm" icon data-tool="up" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => putStep(moveItem(sc.steps, i, i - 1), i - 1, 'up')}><Icon name="chevron-up" /></Button>
                <Button size="sm" icon data-tool="down" aria-label={`Move step ${i + 1} down`} disabled={i === sc.steps.length - 1} onClick={() => putStep(moveItem(sc.steps, i, i + 1), i + 1, 'down')}><Icon name="chevron-down" /></Button>
                <Button size="sm" icon aria-label={`Delete step ${i + 1}`} onClick={() => putStep(sc.steps.filter((_, j) => j !== i), Math.min(i, sc.steps.length - 2))}><Icon name="trash" /></Button>
              </span>
            </li>
          ))}
        </ol>

        {step && (
          <div class="ed-form" role="group" aria-label={`Step ${k + 1}`}>
            <Row label="Note">
              <input class="ed-text" type="text" aria-label="Step note" value={step.note} onInput={(e) => editStep({ note: (e.currentTarget as HTMLInputElement).value }, false)} />
            </Row>
            <Row label="Motion">
              <Check label="Pop open, with a little overshoot" checked={step.ease === 'pop' || (step.ease === undefined && !!step.pop)} onChange={(pop) => editStep({ pop: pop || undefined, ease: undefined })} />
            </Row>
            <Row label="View after">
              <div class="ed-views">
                {VIEW_KEYS.map((key) => (
                  <label key={key} class="ed-pair">
                    <span>{key}</span>
                    <Num label={`View ${key}`} step={key === 's' ? 0.05 : 1} value={(step.view as Record<string, number | undefined> | undefined)?.[key] ?? (key === 's' ? 1 : 0)} onChange={(v) => editStep({ view: { ...step.view, [key]: v } }, false)} />
                  </label>
                ))}
                <Check label="Orbit" checked={!!step.view?.orbit} onChange={(orbit) => {
                  const view = { ...step.view };
                  if (orbit) view.orbit = true;
                  else delete view.orbit;
                  editStep({ view });
                }} />
              </div>
              <span class="lab-sub">Unset values carry over from the step before.</span>
            </Row>

            {ops.map((op, j) => (
              <fieldset key={j} class="ed-op">
                <legend>{isShape(op) ? 'Shape' : 'Fold'} op {j + 1}</legend>
                {isShape(op) ? (
                  <>
                    {Object.entries(op.to).map(([n, p]) => (
                      <div key={n} class="ed-pair">
                        <span>{n}</span>
                        {[0, 1, 2].map((a) => (
                          <Num key={a} label={`${n} ${'xyz'[a]}`} value={p[a]!} onChange={(v) => editOp(j, { ...op, to: { ...op.to, [n]: p.map((q, b) => (b === a ? v : q)) as unknown as [number, number, number] } }, false)} />
                        ))}
                      </div>
                    ))}
                    <Row label="Arc">
                      <Slider label="Arc" min={0} max={1} step={0.01} value={op.arc ?? 0} onChange={(arc) => editOp(j, { ...op, arc }, false)} />
                    </Row>
                    <div class="lab-row">{pickBtn(j, 'to', 'Pick vertices')}</div>
                  </>
                ) : (
                  <>
                    <Row label="Moves">
                      <div class="ed-chips">{tidy(op.set as readonly string[])}</div>
                      {pickBtn(j, 'set', 'Pick moving')}
                      <Button size="sm" disabled={!(op.set as readonly string[]).length} onClick={() => editOp(j, { ...op, set: [] })}>Clear</Button>
                    </Row>
                    <Row label="Crease">
                      <div class="ed-chips">{tidy(op.axis[0] === op.axis[1] ? [op.axis[0]] : op.axis)}</div>
                      {pickBtn(j, 'axis', 'Pick crease')}
                      <Button size="sm" onClick={() => editOp(j, { ...op, axis: [op.axis[1], op.axis[0]] })}>Flip</Button>
                    </Row>
                    <Row label="Angle">
                      <Slider label="Angle in degrees" value={op.angle} min={-180} max={180} onChange={(angle) => editOp(j, { ...op, angle }, false)} />
                      <div class="lab-row">
                        <Button size="sm" onClick={() => editOp(j, { ...op, angle: 180 })}>Flat towards you</Button>
                        <Button size="sm" onClick={() => editOp(j, { ...op, angle: -180 })}>Flat away</Button>
                      </div>
                    </Row>
                    <Row label="Lands">
                      <select
                        class="ed-select"
                        aria-label="Layer order"
                        value={op.land ? ('above' in op.land ? 'above' : 'below') : 'top'}
                        onChange={(e) => {
                          const v = (e.currentTarget as HTMLSelectElement).value;
                          editOp(j, { ...op, land: v === 'top' ? undefined : v === 'above' ? { above: [] } : { below: [] } });
                        }}
                      >
                        <option value="top">Over (or under) everything</option>
                        <option value="above">Just above panels…</option>
                        <option value="below">Just below panels…</option>
                      </select>
                      {op.land && (
                        <div class="ed-chips" role="group" aria-label="Panels it lands against">
                          {Object.keys(sc.panels).map((p) => {
                            const list = 'above' in op.land! ? op.land.above : op.land!.below;
                            const on = list.includes(p);
                            const flip = () => {
                              const next = on ? list.filter((x) => x !== p) : [...list, p];
                              editOp(j, { ...op, land: 'above' in op.land! ? { above: next } : { below: next } });
                            };
                            return (
                              <button key={p} type="button" class="ed-chip ed-chip-btn" aria-pressed={on} onClick={flip}>{p}</button>
                            );
                          })}
                        </div>
                      )}
                    </Row>
                  </>
                )}
                <div class="lab-row">
                  <Button size="sm" disabled={j === 0} onClick={() => editStep({ ops: moveItem(ops, j, j - 1) })}>Up</Button>
                  <Button size="sm" disabled={j === ops.length - 1} onClick={() => editStep({ ops: moveItem(ops, j, j + 1) })}>Down</Button>
                  <Button size="sm" onClick={() => (setPick(null), editStep({ ops: ops.filter((_, i) => i !== j) }))}>Delete op</Button>
                </div>
              </fieldset>
            ))}
            <div class="lab-row">
              <Button size="sm" onClick={() => addOp('fold')}>Add fold op</Button>
              <Button size="sm" onClick={() => addOp('shape')}>Add shape op</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
