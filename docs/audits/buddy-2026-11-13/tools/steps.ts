import { BuddyMotion, describe } from '/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/character';
import { build, render, POSE_NAMES, foldGroups, type PoseName } from '/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/origami';

const poses = (process.argv[2] ? process.argv[2].split(',') : POSE_NAMES) as PoseName[];
const N = 1000;
for (const pose of poses) {
  const m = new BuddyMotion({ mood: 'clear', reduced: true });
  m.pin(pose);
  let prev: Record<string, string> | null = null;
  const stat = { ground: [] as number[], shadeSteps: 0, fillSteps: 0, orderSwaps: [] as number[], fillEvents: [] as number[], groundEvents: [] as number[] };
  let prevOrder = '';
  let bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= N; i++) {
    m.scrub(i / N);
    const pose0 = m.step(0);
    const f = { ...describe(pose0) };
    const pieces = render(build(pose), pose0.paper.angles, pose0.paper.amount);
    const order = pieces.map((p) => p.facet).join(',');
    if (prevOrder && order !== prevOrder) stat.orderSwaps.push(i);
    prevOrder = order;
    if (i === N) for (const p of pieces) for (const [x, y] of p.points) bbox = [Math.min(bbox[0], x), Math.min(bbox[1], y), Math.max(bbox[2], x), Math.max(bbox[3], y)];
    if (prev) {
      if ((f['ground:opacity'] ?? '0') !== (prev['ground:opacity'] ?? '0')) stat.groundEvents.push(i);
      let fill = false;
      for (const k in f) {
        if (/^p\d+:style$/.test(k) && f[k] !== prev[k] && f[k.replace('style', 'd')] !== undefined) fill = true;
        if (/^h[ab]\d+:opacity$/.test(k) && f[k] !== prev[k]) stat.shadeSteps++;
      }
      if (fill) stat.fillEvents.push(i);
    }
    prev = f;
  }
  const groups = foldGroups(pose).length;
  console.log(`${pose}: groups ${groups} facets ${build(pose).facets.length} | paint-order changes ${stat.orderSwaps.length} | fill tone steps ${stat.fillEvents.length} | ground opacity steps ${stat.groundEvents.length} (${stat.groundEvents.slice(0, 30).join(' ')}) | bbox at rest ${bbox.map((x) => x.toFixed(1)).join(' ')}`);
  if (process.argv[3]) console.log('  order swaps at', stat.orderSwaps.join(' '), '\n  fill steps at', stat.fillEvents.join(' '));
}
