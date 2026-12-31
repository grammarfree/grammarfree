/* The lab's gallery views: the sequence, every mood, every model, the matrix of both, and the sizes. Each fills a tab in the centre dock. */

import { Buddy } from '../ui/Buddy';
import type { Mood } from '../ui/Buddy';
import type { LabPoseName as PoseName } from './models';
import { POSE_NAMES } from './models';

import { MOODS, POSE_LABEL, POSE_NOTE } from './params';

const MODELS = POSE_NAMES.filter((p) => p !== 'flat');

export interface GalleryProps {
  mood: Mood;
  /** The held model, or null while the buddy follows the mood. */
  pinned: PoseName | null;
  groups: number;
  /** What each fold of the held model does. */
  notes: readonly string[];
  fold: number | null;
  rev: number;
  /** What a click on a tile does: hold a model, set the mood, scrub the held model. */
  choosePose: (p: PoseName) => void;
  setMood: (m: Mood) => void;
  scrub: (t: number) => void;
}

export function SequencePanel({ mood, pinned, groups, notes, rev, fold, scrub }: GalleryProps) {
  // One picture per fold; a model of one or two folds is shown part way through them as well.
  const per = groups <= 2 ? 4 : 1;
  const frames = Array.from({ length: groups * per + 1 }, (_, i) => i / per);
  return (
    <div class="gal">
      <p class="lab-sub">{pinned ? `${POSE_LABEL[pinned]}, fold by fold. Click a picture to hold the paper there.` : 'Pick a model in the toolbar to see its folds laid out.'}</p>
      {pinned && (
        <ol class="lab-film">
          {frames.map((n) => {
            const t = groups ? n / groups : 0;
            const text = n === 0 ? 'Flat sheet' : Number.isInteger(n) ? `${n}. ${notes[n - 1] ?? 'Folded'}` : `Fold ${Math.ceil(n)}, ${Math.round((n % 1) * 100)}%`;
            return (
              <li key={`${pinned}-${n}`}>
                <button type="button" class="tile" aria-pressed={fold !== null && Math.abs(fold * groups - n) < 0.5 / per} onClick={() => scrub(t)}>
                  <Buddy mood={mood} pose={pinned} scrub={t} size={104} still rev={rev} />
                  <span>{text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export function MoodsPanel({ mood, setMood }: GalleryProps) {
  return (
    <div class="gal">
      <p class="lab-sub">Each with the fold it settles into.</p>
      <ul class="lab-grid">
        {MOODS.map((m) => (
          <li key={m.value} data-mood={m.value}>
            <button type="button" class="lab-cell tile" aria-pressed={m.value === mood} onClick={() => setMood(m.value)}>
              <Buddy mood={m.value} size={88} react />
              <strong>{m.label}</strong>
              <span>{m.note}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ModelsPanel({ mood, pinned, choosePose }: GalleryProps) {
  return (
    <div class="gal">
      <p class="lab-sub">Every model folded on the current mood. Click one to hold it; any model can fold into any other and back.</p>
      <ul class="lab-grid">
        {MODELS.map((p) => (
          <li key={p} data-pose={p}>
            <button type="button" class="lab-cell tile" aria-pressed={p === pinned} onClick={() => choosePose(p)}>
              <Buddy mood={mood} pose={p} size={96} react />
              <strong>{POSE_LABEL[p]}</strong>
              <span>{POSE_NOTE[p]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MatrixPanel({ mood, pinned, choosePose, setMood }: GalleryProps) {
  return (
    <div class="gal">
      <p class="lab-sub">The face shows on the folds that keep the note's front: flat, dog-ear, grip, peek, tucked in and droop. The rest hide it. Click a cell to hold that model in that mood.</p>
      <div class="lab-matrix" role="table" aria-label="Moods by model">
        <div class="lab-matrix-row lab-matrix-head" role="row">
          <span role="columnheader" />
          {MOODS.map((m) => (
            <span key={m.value} role="columnheader">{m.label}</span>
          ))}
        </div>
        {POSE_NAMES.map((p) => (
          <div key={p} class="lab-matrix-row" role="row" data-pose={p}>
            <span role="rowheader">{POSE_LABEL[p]}</span>
            {MOODS.map((m) => (
              <span key={m.value} role="cell">
                <button type="button" class="tile" aria-pressed={p === pinned && m.value === mood} aria-label={`${POSE_LABEL[p]}, ${m.label}`} onClick={() => (setMood(m.value), choosePose(p))}>
                  <Buddy mood={m.value} pose={p} scrub={1} size={72} still />
                </button>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SizesPanel({ mood, pinned, fold }: GalleryProps) {
  return (
    <div class="gal">
      <p class="lab-sub">The corner of a text field draws it at 16 to 32 pixels; the panel at 30 and 56.</p>
      <div class="lab-sizes">
        {[16, 20, 24, 32, 48].map((s) => (
          <figure key={s}>
            <Buddy mood={mood} pose={pinned} scrub={pinned ? fold : null} size={s} react />
            <figcaption>{s}px</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
