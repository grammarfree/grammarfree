/*
  The buddy lab's names for moods, folds and movement levels, and the query string
  that sets its starting state. A parameter takes an id (mood=curious) or the name
  the lab shows for it (mood=ideas, pose=paper-plane, motion=still), in any case.
*/

import { CELEBRATION_FOR, type Liveliness, type Mood } from '../ui/buddy/character';
import { POSE_NAMES, type LabPoseName as PoseName } from './models';

import { isBuddyColor, type BuddyColor } from '../ui/buddy/palette';

export interface Option<T extends string> {
  value: T;
  label: string;
}

export const MOODS: (Option<Mood> & { note: string })[] = [
  { value: 'clear', label: 'Clear', note: 'Nothing to fix' },
  { value: 'checking', label: 'Checking', note: 'A check is running' },
  { value: 'curious', label: 'Ideas', note: 'Clarity, tone or delivery ideas' },
  { value: 'surprised', label: 'Mistake', note: 'Spelling or grammar to fix' },
  { value: 'asleep', label: 'Paused', note: 'Nothing can check here' },
  { value: 'error', label: 'Error', note: 'The AI check failed' },
  { value: 'done', label: 'Done', note: 'A rewrite just landed' },
];

export const POSE_LABEL: Record<PoseName, string> = {
  flat: 'Flat',
  dogear: 'Dog-ear',
  grip: 'Grip',
  peek: 'Corner peek',
  tucked: 'Tucked in',
  hat: 'Hat',
  plane: 'Paper plane',
  fan: 'Fan',
  droop: 'Droop',
  crane: 'Crane',
  boat: 'Boat',
  helmet: 'Samurai helmet',
  butterfly: 'Butterfly',
  lotus: 'Lotus',
};

export const POSE_NOTE: Record<PoseName, string> = {
  flat: 'At rest',
  dogear: 'Lab only: a folded corner',
  grip: 'Checking: corner holds the magnifier',
  peek: 'Lab only: a corner lifts to look',
  tucked: 'Paused: the note pulled up like a blanket',
  hat: 'Lab only: a newspaper hat',
  plane: `Done: a rewrite just landed, for ${CELEBRATION_FOR}s`,
  fan: 'All clear after fixes',
  droop: 'Error',
  crane: 'Lab only: folded bird',
  boat: 'Lab only: a small sailing boat',
  helmet: 'Lab only: a kabuto with its horns out',
  butterfly: 'Lab only: wings spread from a folded body',
  lotus: 'Lab only: four petals turned out of a small square',
};

export const POSES: Option<PoseName | 'auto'>[] = [
  { value: 'auto', label: 'Follow mood' },
  ...POSE_NAMES.map((p) => ({ value: p, label: POSE_LABEL[p] })),
];

export const MOTION: Option<Liveliness>[] = [
  { value: 'lively', label: 'Lively' },
  { value: 'calm', label: 'Calm' },
  { value: 'still', label: 'Still (reduced motion)' },
];

/** Letters only, lower case: "Dog-ear", "dog ear" and "dogear" all match. */
const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** The option whose id or shown name (without a trailing aside in brackets) is `raw`. */
export function match<T extends string>(raw: string | null, options: readonly Option<T>[]): T | null {
  if (!raw) return null;
  const k = key(raw);
  const hit = options.find((o) => key(o.value) === k || key(o.label) === k || key(o.label.replace(/\s*\(.*\)$/, '')) === k);
  return hit ? hit.value : null;
}

export interface LabStart {
  mood: Mood;
  pose: PoseName | 'auto';
  paper: BuddyColor;
  motion: Liveliness;
  /** How far through the held model's folds to start, 0 to 1, or null to play them. */
  fold: number | null;
  /** Open with the editor on (`edit=1`). */
  edit: boolean;
}

/** The lab's starting state from a query string such as `?mood=ideas&pose=hat&paper=sky&motion=still`. */
export function readParams(search: string): LabStart {
  const q = new URLSearchParams(search);
  const paper = q.get('paper')?.toLowerCase() ?? null;
  return {
    mood: match(q.get('mood'), MOODS) ?? 'clear',
    pose: match(q.get('pose'), POSES) ?? 'auto',
    paper: isBuddyColor(paper) ? paper : 'lemon',
    motion: match(q.get('motion'), MOTION) ?? 'lively',
    edit: q.has('edit') && !['0', 'false', 'no'].includes(q.get('edit')!.toLowerCase()),
    fold: q.has('fold') && Number.isFinite(Number(q.get('fold'))) ? Math.min(1, Math.max(0, Number(q.get('fold')))) : null,
  };
}
