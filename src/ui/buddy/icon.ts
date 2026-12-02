/*
  The buddy as a still picture: the toolbar button and the extension's icon files.
  It is the face the engine draws (character.ts), posed and held still, so the
  button looks like the buddy in the popup and on the page. Each picture is a list
  of shapes in the buddy's 24-unit space, which `iconSvg` writes as SVG (for the
  icon files) and `drawIcon` paints onto a canvas (for the live toolbar button,
  in the user's paper colour).
*/

import templates from './icon-shapes.json';
import { PAPERS, type BuddyColor } from './palette';

/** What the button shows: the buddy at work, or asleep when grammarfree is off for the page. */
export type IconMood = 'clear' | 'asleep';

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export interface Shape {
  d: string;
  m: Matrix;
  fill?: string;
  stroke?: string;
  width?: number;
  alpha: number;
}


/** The note fills the icon edge to edge, its tilt kept inside: the same crop as the website's favicon. */
const VIEW = { x: 2.5, y: 2.5, size: 19 };

/** Take `t` of the colour out of a #rrggbb, keeping its lightness. */
function desaturate(hex: string, t: number) {
  const [r, g, b] = [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) as [number, number, number];
  const grey = 0.299 * r + 0.587 * g + 0.114 * b;
  return `#${[r, g, b].map((c) => Math.round(c + (grey - c) * t).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The buddy in `color`, posed for `mood`, as shapes to paint in order. The icon is
 * always the flat note (a fold would not read at toolbar size); only the face
 * changes. Asleep, its paper loses most of its colour so an off button reads as
 * off at a glance. `small` is for 16 pixels: glints and z's would blur into
 * smudges there, so it keeps only bolder eyes and mouth.
 */
export function buddyShapes(color: BuddyColor, mood: IconMood, { small = false } = {}): Shape[] {
  const base = PAPERS[color] ?? PAPERS.lemon;
  const fade = mood === 'asleep' ? 0.75 : 0;
  const paper = { ...base, paper: desaturate(base.paper, fade) };
  const shapes = templates[mood][small ? 'small' : 'full'] as Shape[];
  return shapes.map(shape => ({ ...shape, fill: shape.fill === 'paper' ? paper.paper : shape.fill }));
}


const r = (x: number) => String(Math.round(x * 1000) / 1000);

/** The shapes as an SVG document, cropped to the note. */
export function iconSvg(shapes: Shape[]): string {
  const body = shapes
    .map((s) => {
      const attrs = [
        `d="${s.d}"`,
        `transform="matrix(${s.m.map(r).join(' ')})"`,
        `fill="${s.fill ?? 'none'}"`,
        s.stroke ? `stroke="${s.stroke}" stroke-width="${r(s.width ?? 1)}" stroke-linecap="round" stroke-linejoin="round"` : '',
        s.alpha < 1 ? `opacity="${r(s.alpha)}"` : '',
      ];
      return `  <path ${attrs.filter(Boolean).join(' ')}/>`;
    })
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.size} ${VIEW.size}">\n${body}\n</svg>\n`;
}

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Paint the shapes into a `size`-pixel square. */
export function drawIcon(ctx: Ctx, shapes: Shape[], size: number) {
  const k = size / VIEW.size;
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    ctx.setTransform(k, 0, 0, k, -VIEW.x * k, -VIEW.y * k);
    ctx.transform(...s.m);
    ctx.globalAlpha = s.alpha;
    const path = new Path2D(s.d);
    if (s.fill) {
      ctx.fillStyle = s.fill;
      ctx.fill(path);
    }
    if (s.stroke) {
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.width ?? 1;
      ctx.stroke(path);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
}
