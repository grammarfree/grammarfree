/*
  `pnpm buddy:measure`: the product buddy's numbers, as tables, with no browser. It plays the same scenarios as
  tests/buddy-product.test.ts (tests/helpers/buddy-play.ts) through the real engine at 60 frames a second and prints,
  for each: when every fold stood finished and for how long, what was wrong at each hand-off between the note and a
  fold, and how the drawing stepped. The tests hold the contracts; this shows the measurements behind them, for when
  one fails or a number needs choosing.

    pnpm buddy:measure                 every scenario
    pnpm buddy:measure done mistake    only these
    pnpm buddy:measure --steps         also count the steps each model's drawing takes over one scrub (slow)
*/
import { DONE_FOR } from '../src/content/mood';
import { BuddyMotion, CELEBRATION_FOR, describe, FAN_FOR } from '../src/ui/buddy/character';
import { POSE_NAMES } from '../src/lab/models';
import { build, foldGroups, render, type PoseName } from '../src/ui/buddy/origami';
import { apart, see } from '../tests/helpers/buddy-frame';
import { DT, faceBackAfter, faceless, faceShown, folded, glintAstray, padOpacity, padShowing, SCENARIOS, shift, shotsOf, timeline, type Shot } from '../tests/helpers/buddy-play';

const args = process.argv.slice(2);
const steps = args.includes('--steps');
const only = args.filter((a) => !a.startsWith('--'));
const say = (s = '') => process.stdout.write(`${s}\n`);
const sec = (v: number | null) => (v === null ? 'never' : `${v.toFixed(2)} s`);
/** A run of frames as "first..last (n frames)". */
const span = (shots: readonly Shot[]) => (shots.length ? `${shots[0]!.t.toFixed(2)}..${shots[shots.length - 1]!.t.toFixed(2)} s (${shots.length} frames)` : 'never');

say(`DONE_FOR ${DONE_FOR / 1000} s (src/content/mood.ts)   CELEBRATION_FOR ${CELEBRATION_FOR} s   FAN_FOR ${FAN_FOR} s (src/ui/buddy/character.ts)`);

for (const sc of SCENARIOS) {
  if (only.length && !only.includes(sc.name)) continue;
  const shots = shotsOf(sc.name);
  say(`\n== ${sc.name}: ${sc.note}`);
  say(`   ${sc.start}${sc.actions.map(([t, mood]) => ` -> ${mood} at ${t} s`).join('')}${sc.calm ? ' (calm)' : ''}`);

  // What happened, in order.
  let before = shots[0]!;
  for (const s of shots.slice(1)) {
    if (s.current !== before.current) say(`   ${s.t.toFixed(2)} s  paper recut ${before.current} -> ${s.current}`);
    if (s.resting !== before.resting) say(`   ${s.t.toFixed(2)} s  ${s.resting ? `resting in ${s.current}` : 'moving'}`);
    const [was, is] = [faceShown(before.frame) >= 0.99, faceShown(s.frame) >= 0.99];
    if (was !== is) say(`   ${s.t.toFixed(2)} s  face ${is ? 'fully back' : 'starts to go'}`);
    before = s;
  }

  for (const pose of new Set(shots.filter(folded).map((s) => s.current))) {
    const t = timeline(shots, pose);
    say(`   ${pose}: got ${t.furthest.toFixed(2)} of ${t.steps} folds; finished at ${sec(t.folded)}, stood ${t.held.toFixed(2)} s; note back at ${sec(t.back)}`);
  }
  const late = sc.actions.slice(1).map(([at, mood]) => `${mood} ${sec(faceBackAfter(shots, at))}`);
  if (late.length) say(`   a face on resting paper after each later action: ${late.join(', ')}`);

  // The hand-offs.
  say(`   face on a folding sculpture: ${span(shots.filter((s) => faceless(s.current) && folded(s) && faceShown(s.frame) > 0.01))}`);
  say(`   pad drawn part-faded:        ${span(shots.filter((s) => padOpacity(s.frame).some((o) => o > 0.001 && o < 0.999)))}`);
  say(`   blank sheet lying flat:      ${span(shots.filter((s) => faceless(s.current) && !folded(s)))}`);
  say(`   glint off its eye:           ${span(shots.filter((s) => glintAstray(s.frame) > 0.1))}`);
  for (let i = 1; i < shots.length; i++) {
    const [a, b, c] = [shots[i - 1]!, shots[i]!, shots[i + 1]];
    if (a.current === b.current) continue;
    const row = (x: Shot, y: Shot) => {
      const j = apart(see(x.frame), see(y.frame));
      return `outline ${shift(x.frame, y.frame).toFixed(2)}, fill ${j.fill.toFixed(1)}, shadow ${j.shadow.toFixed(1)}`;
    };
    say(`   recut ${a.current} -> ${b.current} at ${b.t.toFixed(2)} s: ${row(a, b)}; next frame ${c ? row(b, c) : '-'}; pad showing ${padShowing(a.frame).toFixed(1)} -> ${padShowing(b.frame).toFixed(1)} at ${padOpacity(a.frame)[0]} -> ${padOpacity(b.frame)[0]}`);
  }
}

if (steps) {
  say('\n== steps over one scrub of each model (1000 positions)');
  const N = 1000;
  for (const pose of POSE_NAMES as PoseName[]) {
    const m = new BuddyMotion({ mood: 'clear', reduced: true });
    m.pin(pose);
    let prev: Record<string, string> | null = null;
    let order = '';
    const stat = { ground: 0, fill: 0, swaps: 0, biggest: 0 };
    for (let i = 0; i <= N; i++) {
      m.scrub(i / N);
      const p = m.step(0);
      const f = describe(p);
      const now = render(build(pose), p.paper.angles, p.paper.amount).map((q) => q.facet).join(',');
      if (order && now !== order) stat.swaps++;
      order = now;
      if (prev) {
        const [a, b] = [Number(prev['ground:opacity'] ?? 0), Number(f['ground:opacity'] ?? 0)];
        if (a !== b) stat.ground++;
        stat.biggest = Math.max(stat.biggest, Math.abs(a - b));
        let fill = false;
        for (const k in f) if (/^p\d+:style$/.test(k) && f[k] !== prev[k]) fill = true;
        if (fill) stat.fill++;
      }
      prev = f;
    }
    say(`   ${pose.padEnd(10)} ${foldGroups(pose).length} groups, ${String(build(pose).facets.length).padStart(2)} panels | paint order changes ${String(stat.swaps).padStart(3)} | fill restyled on ${String(stat.fill).padStart(3)} | ground opacity changes ${String(stat.ground).padStart(3)}, biggest ${stat.biggest.toFixed(4)}`);
  }
}

// The resting note: how often its outline moves and by how much (audit M5).
{
  const m = new BuddyMotion({ mood: 'clear', seed: 3 });
  for (let i = 0; i < 300; i++) m.step(DT);
  const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  let before = describe(m.step(DT))['p0:d']!;
  const moved: number[] = [];
  for (let i = 0; i < 1200; i++) {
    const now = describe(m.step(DT))['p0:d']!;
    if (now !== before) {
      const [a, b] = [nums(before), nums(now)];
      moved.push(Math.max(...b.map((v, k) => Math.abs(v - (a[k] ?? v)))));
    }
    before = now;
  }
  moved.sort((a, b) => a - b);
  say(`\n== the resting note over 20 s: its outline moved on ${moved.length} of 1200 frames; each move ${moved[0]?.toFixed(3) ?? 0} to ${moved[moved.length - 1]?.toFixed(3) ?? 0} units (median ${moved[moved.length >> 1]?.toFixed(3) ?? 0})`);
}
