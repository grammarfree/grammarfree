/*
  The timeline of a model as Play runs it: one row per fold, as long as the fold plays, with the
  beats (hinges or creases folding together) laid out inside it and the easing curve drawn behind them.
  Click a fold to select it; press on the ruler or on an empty stretch of a row and drag to scrub
  (arrow keys nudge the playhead, Up and Down walk the folds). Below it, a sculpture step's motion:
  a preset or your own cubic-bezier, and the bounce.
*/

import { useRef } from 'preact/hooks';
import { Button } from '../../ui/components';
import { EASE_CURVES, type BuiltSculpt, type SculptStep, type StepEase } from '../../ui/buddy/sculpt';
import { STEP_EASES } from '../validate';
import { ARROWS, Num, Row, Slider } from './fields';
import { foldAtTime, timeAt, timelineOf } from '../playback';

const EASE_LABEL: Record<(typeof STEP_EASES)[number], string> = { crease: 'Crease', settle: 'Settle', in: 'Ease in', out: 'Ease out', inOut: 'Ease in-out', linear: 'Linear', pop: 'Pop' };
const kindOf = (s: SculptStep): StepEase => s.ease ?? (s.pop ? 'pop' : s.bounce === undefined ? 'crease' : 'settle');
const samples = (curve: (t: number) => number, n = 48) => Array.from({ length: n + 1 }, (_, i) => [i / n, curve(i / n)] as const);

/** One fold on the timeline. */
export interface TimelineRow {
  note: string;
  /** How long it plays, in folds. */
  span: number;
  curve: (t: number) => number;
  beats: readonly { from: number; to: number }[];
  /** The curve's name, read out with the bar. */
  ease: string;
}

/** A sculpture's steps as timeline rows. */
export const sculptRows = (built: BuiltSculpt, steps: readonly SculptStep[]): TimelineRow[] =>
  steps.slice(0, built.beats.length).map((st, k) => {
    const kind = kindOf(st);
    return { note: st.note ?? 'Untitled step', span: built.span[k]!, curve: (t) => built.curves[k]!(t), beats: built.beats[k]!, ease: typeof kind === 'string' ? kind : 'custom curve' };
  });

interface TimelineProps {
  rows: readonly TimelineRow[];
  sel: number;
  /** `reveal`: also take the step's lines into the code editor. */
  onSelect: (k: number, reveal: boolean) => void;
  fold: number;
  setFold: (t: number) => void;
}

const fmt = (s: number) => s.toFixed(2);

export function TimelineView({ rows, sel, onSelect, fold, setFold }: TimelineProps) {
  const track = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const tl = timelineOf(rows.map((r) => r.span));
  const total = tl.total || 1;
  const pct = (s: number) => `${(s / total) * 100}%`;
  const now = timeAt(tl, fold);
  const ticks = Array.from({ length: Math.floor(tl.total) + 1 }, (_, i) => i);
  // Half seconds, so the lines down the rows are the ruler's own.
  const half = `${50 / total}%`;
  const at = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    return r && r.width ? Math.min(tl.total, Math.max(0, ((clientX - r.left) / r.width) * tl.total)) : null;
  };
  const scrub = (e: { clientX: number }) => {
    const s = at(e.clientX);
    if (s !== null) setFold(foldAtTime(tl, s));
  };
  /** Start a drag on `el`: it keeps the pointer until release, so the playhead follows past the edges. */
  const grab = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrub(e);
  };
  const nudge = (e: KeyboardEvent) => {
    const big = e.shiftKey ? 0.25 : 0.05;
    const to = e.key === 'ArrowLeft' ? now - big : e.key === 'ArrowRight' ? now + big : e.key === 'Home' ? 0 : e.key === 'End' ? tl.total : null;
    if (to === null) return;
    e.preventDefault();
    setFold(foldAtTime(tl, to));
  };
  /** Up and Down walk the steps, keeping focus on the same kind of control. */
  const walk = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const k = Number(t.closest<HTMLElement>('[data-k]')?.dataset.k);
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || Number.isNaN(k)) return;
    const to = Math.min(rows.length - 1, Math.max(0, k + (e.key === 'ArrowUp' ? -1 : 1)));
    e.preventDefault();
    if (to === k) return;
    onSelect(to, true);
    const kind = t.closest<HTMLElement>('[data-k]')!.dataset.kind;
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-k="${to}"][data-kind="${kind}"]`)?.focus());
  };
  return (
    <div class="tl" data-testid="timeline">
      <div class="tl-grid" ref={grid} style={{ '--tl-half': half }} onKeyDown={walk}>
        <span class="tl-time" aria-live="off"><strong>{fmt(now)}</strong> / {fmt(tl.total)} s</span>
        <div
          class="tl-ruler"
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuemax={Number(fmt(tl.total))}
          aria-valuenow={Number(fmt(now))}
          aria-valuetext={`${fmt(now)} of ${fmt(tl.total)} seconds`}
          onPointerDown={grab}
          onPointerMove={(e) => e.buttons && scrub(e)}
          onKeyDown={nudge}
        >
          {ticks.map((s) => (
            <span key={s} class="tl-tick" style={{ left: pct(s) }}>{s}s</span>
          ))}
          <span class="tl-flag" style={{ left: pct(now) }} aria-hidden="true" />
        </div>
        {rows.map(({ note, beats, curve, ease }, k) => {
          const pts = samples(curve);
          const lo = Math.min(0, ...pts.map((p) => p[1])), hi = Math.max(1, ...pts.map((p) => p[1]));
          return [
            <button key={`l${k}`} type="button" class="tl-label" data-k={k} data-kind="label" aria-pressed={k === sel} data-selected={k === sel || undefined} onClick={() => onSelect(k, true)} title={note}>
              <span class="ed-n">{k + 1}</span>
              <span class="ed-item-text">{note}</span>
            </button>,
            <div key={`t${k}`} class="tl-row" onPointerDown={(e) => e.target === e.currentTarget && grab(e)} onPointerMove={(e) => e.buttons && e.target === e.currentTarget && scrub(e)}>
              <button
                type="button"
                class="tl-bar"
                data-k={k}
                data-kind="bar"
                data-selected={k === sel || undefined}
                aria-pressed={k === sel}
                aria-label={`Fold ${k + 1}: ${note}, ${ease}, plays ${beats.length} ${beats.length === 1 ? 'beat' : 'beats'}`}
                style={{ left: pct(tl.starts[k]!), width: pct(tl.lens[k]!) }}
                onClick={() => onSelect(k, true)}
              >
                <svg class="tl-curve" viewBox={`0 ${-hi} 1 ${hi - lo}`} preserveAspectRatio="none" aria-hidden="true">
                  <polyline points={pts.map(([x, y]) => `${x},${-y}`).join(' ')} vector-effect="non-scaling-stroke" />
                </svg>
                {beats.map((b, i) => (
                  <span key={i} class="tl-beat" style={{ left: `${b.from * 100}%`, width: `${(b.to - b.from) * 100}%`, top: `${(i / beats.length) * 100}%`, height: `${100 / beats.length}%` }} />
                ))}
              </button>
            </div>,
          ];
        })}
        <div class="tl-head" style={{ left: `calc(var(--tl-label) + (100% - var(--tl-label)) * ${now / total})` }} aria-hidden="true" />
      </div>
    </div>
  );
}

interface InspectorProps {
  built: BuiltSculpt;
  step: SculptStep;
  k: number;
  edit: (patch: Partial<SculptStep>, fresh?: boolean) => void;
}

/** The curve box: x is time through the step, y is how far each hinge has turned; y may leave 0..1 to overshoot. */
const BOX = { x0: 28, w: 150, y0: 150, h: 100, size: 200, top: 28, tall: 144 } as const;

export function MotionInspector({ built, step, k, edit }: InspectorProps) {
  const svg = useRef<SVGSVGElement>(null);
  const kind = kindOf(step);
  const bezier = typeof kind === 'string' ? (kind in EASE_CURVES ? EASE_CURVES[kind as keyof typeof EASE_CURVES] : null) : kind;
  const custom = typeof kind !== 'string';
  const pick = (name: (typeof STEP_EASES)[number]) => edit({ ease: name === 'crease' ? undefined : name, pop: undefined, ...(name === 'settle' ? {} : { bounce: undefined }) });
  const setBezier = (b: readonly number[], fresh = false) => edit({ ease: [b[0]!, b[1]!, b[2]!, b[3]!], pop: undefined }, fresh);
  const move = (i: 0 | 1, x: number, y: number) => {
    if (!bezier) return;
    const next = [...bezier];
    next[i * 2] = Math.round(Math.min(1, Math.max(0, x)) * 100) / 100;
    next[i * 2 + 1] = Math.round(Math.min(2, Math.max(-1, y)) * 100) / 100;
    setBezier(next);
  };
  const handle = (i: 0 | 1) => ({
    onKeyDown(e: KeyboardEvent) {
      const by = ARROWS[e.key];
      if (!bezier || !by) return;
      e.preventDefault();
      const d = e.shiftKey ? 0.1 : 0.02;
      move(i, bezier[i * 2]! + by[0] * d, bezier[i * 2 + 1]! - by[1] * d);
    },
    onPointerDown(e: PointerEvent) {
      if (!bezier) return;
      e.preventDefault();
      const el = e.currentTarget as SVGElement;
      el.setPointerCapture(e.pointerId);
      setBezier(bezier, true);
    },
    onPointerMove(e: PointerEvent) {
      const el = e.currentTarget as SVGElement;
      const r = svg.current?.getBoundingClientRect();
      if (!bezier || !r || !el.hasPointerCapture(e.pointerId)) return;
      move(i, (((e.clientX - r.left) / r.width) * BOX.size - BOX.x0) / BOX.w, (BOX.y0 - BOX.top - ((e.clientY - r.top) / r.height) * BOX.tall) / BOX.h);
    },
  });
  const px = (x: number) => BOX.x0 + x * BOX.w;
  const py = (y: number) => BOX.y0 - y * BOX.h;
  const pts = samples((t) => built.curves[k]!(t), 64);

  return (
    <div class="mi" data-testid="motion">
      <div class="mi-plot">
        <svg ref={svg} viewBox={`0 ${BOX.top} ${BOX.size} ${BOX.tall}`} role="group" aria-label="Easing curve">
          <rect x={BOX.x0} y={py(1)} width={BOX.w} height={BOX.h} class="mi-unit" />
          <line x1={BOX.x0} x2={BOX.x0 + BOX.w} y1={py(1)} y2={py(1)} class="mi-guide" />
          <line x1={BOX.x0} x2={BOX.x0 + BOX.w} y1={py(0)} y2={py(0)} class="mi-guide" />
          <text x={BOX.x0 - 4} y={py(1) + 3} class="mi-tick" text-anchor="end">1</text>
          <text x={BOX.x0 - 4} y={py(0) + 3} class="mi-tick" text-anchor="end">0</text>
          {bezier && (
            <g class="mi-arms">
              <line x1={px(0)} y1={py(0)} x2={px(bezier[0]!)} y2={py(bezier[1]!)} />
              <line x1={px(1)} y1={py(1)} x2={px(bezier[2]!)} y2={py(bezier[3]!)} />
            </g>
          )}
          <polyline class="mi-curve" points={pts.map(([x, y]) => `${px(x)},${py(y)}`).join(' ')} />
          {bezier &&
            ([0, 1] as const).map((i) => (
              <circle key={i} class="mi-handle" cx={px(bezier[i * 2]!)} cy={py(bezier[i * 2 + 1]!)} r="6" tabindex={0} role="slider" aria-label={`Handle ${i + 1}`} aria-valuetext={`${bezier[i * 2]}, ${bezier[i * 2 + 1]}`} {...handle(i)} />
            ))}
        </svg>
      </div>
      <div class="mi-form">
        <Row label="Easing">
          <div class="ed-chips">
            {STEP_EASES.map((n) => (
              <button key={n} type="button" class="ed-chip ed-chip-btn" aria-pressed={kind === n} onClick={() => pick(n)}>
                {EASE_LABEL[n]}
              </button>
            ))}
            <button type="button" class="ed-chip ed-chip-btn" aria-pressed={custom} onClick={() => setBezier(bezier ?? EASE_CURVES.inOut, true)}>
              Custom
            </button>
          </div>
        </Row>
        <Row label="Bezier">
          {bezier ? (
            (['x1', 'y1', 'x2', 'y2'] as const).map((n, i) => (
              <label key={n} class="ed-pair">
                <span>{n}</span>
                <Num label={`Curve ${n}`} step={0.05} min={i % 2 ? -1 : 0} max={i % 2 ? 2 : 1} value={bezier[i]!} onChange={(v) => setBezier(bezier.map((b, j) => (j === i ? v : b)))} />
              </label>
            ))
          ) : (
            <span class="lab-sub">{kind === 'linear' ? 'Linear has no curve.' : kind === 'crease' ? 'The flap swings over, stops, and is pressed.' : 'A spring: set its bounce.'}</span>
          )}
        </Row>
        {kind === 'settle' && (
          <Row label="Bounce">
            <Slider label="Bounce" value={step.bounce ?? 0.75} min={0} max={1} step={0.05} onChange={(bounce) => edit({ bounce }, false)} />
          </Row>
        )}
        <Row label="Time">
          <Num label="Time, in folds" step={0.05} min={0.1} max={4} value={step.time ?? 1} onChange={(time) => edit({ time: time === 1 ? undefined : time }, false)} />
        </Row>
        <p class="lab-sub">
          {built.beats[k]!.length} {built.beats[k]!.length === 1 ? 'beat' : 'beats'}, played over {built.span[k]!.toFixed(2)} {built.span[k] === 1 ? 'fold' : 'folds'}.
          <Button size="sm" class="mi-reset" disabled={step.ease === undefined && step.bounce === undefined && step.time === undefined && !step.pop} onClick={() => edit({ ease: undefined, bounce: undefined, time: undefined, pop: undefined })}>Reset motion</Button>
        </p>
      </div>
    </div>
  );
}
