import type { RewriteMode } from '../../core/types';

/**
 * The quick rewrites, once for the Rewrite tab and the selection toolbar.
 * `label` is the Rewrite tab's button; `short` is the toolbar's. The first three
 * sit on the toolbar's top row with an icon; the rest are under More.
 */
export const MODES: { mode: Exclude<RewriteMode, 'custom' | 'restyle'>; label: string; short: string; first?: true }[] = [
  { mode: 'improve', label: 'Improve it', short: 'Improve', first: true },
  { mode: 'shorten', label: 'Make it shorter', short: 'Shorten', first: true },
  { mode: 'simplify', label: 'Simplify it', short: 'Simplify', first: true },
  { mode: 'formal', label: 'Make it formal', short: 'Formal' },
  { mode: 'friendly', label: 'Make it friendlier', short: 'Friendlier' },
  { mode: 'confident', label: 'Sound more confident', short: 'Confident' },
  { mode: 'expand', label: 'Expand it', short: 'Expand' },
  { mode: 'fix', label: 'Fix mistakes only', short: 'Fix mistakes' },
];
