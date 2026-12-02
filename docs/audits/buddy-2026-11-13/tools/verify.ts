const t0 = performance.now();
const { BuddyMotion, describe } = await import('/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/character');
const { build, render } = await import('/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/origami');
console.log('import of character.ts (builds every model for SLOTS):', (performance.now() - t0).toFixed(1), 'ms (includes jiti transpile)');
const DT = 1 / 60;
// A. first crane frame
{
  const m = new BuddyMotion({ mood: 'clear', seed: 3 });
  for (let i = 0; i < 240; i++) describe(m.step(DT));
  m.setMood('done');
  const times: number[] = [];
  for (let i = 0; i < 12; i++) { const a = performance.now(); describe(m.step(DT)); times.push(performance.now() - a); }
  console.log('clear->done, describe() ms for the first 12 frames:', times.map((x) => x.toFixed(1)).join(' '));
}
// B. idle flat note: how often does the outline move, and by how much
{
  const m = new BuddyMotion({ mood: 'clear', seed: 3 });
  for (let i = 0; i < 300; i++) describe(m.step(DT));
  let prev = '', changes = 0, frames = 1200, maxStep = 0; const steps: number[] = [];
  const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  let prevN: number[] = [];
  for (let i = 0; i < frames; i++) {
    const f = describe(m.step(DT));
    const d = f['p0:d']!;
    if (prev && d !== prev) { changes++; const a = nums(d); let mx = 0; for (let k = 0; k < a.length; k++) mx = Math.max(mx, Math.abs(a[k]! - (prevN[k] ?? a[k]!))); steps.push(mx); maxStep = Math.max(maxStep, mx); }
    prev = d; prevN = nums(d);
  }
  steps.sort((a, b) => a - b);
  console.log(`idle clear, 20s: outline path changed on ${changes}/${frames} frames (${(changes / 20).toFixed(1)}/s); step size median ${steps[steps.length >> 1]?.toFixed(3)} max ${maxStep.toFixed(3)} units (x size/24 px)`);
}
// C. extents through the whole real playback, pieces only (before the rig's own transform)
for (const [mood0, mood1, secs, label] of [['clear', 'done', 9, 'crane'], ['surprised', 'clear', 2, 'fan']] as const) {
  const m = new BuddyMotion({ mood: mood0, seed: 3 });
  for (let i = 0; i < 240; i++) m.step(DT);
  m.setMood(mood1);
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < secs * 60; i++) {
    const p = m.step(DT);
    if (p.paper.name === 'flat') continue;
    for (const piece of render(build(p.paper.name), p.paper.angles, p.paper.amount)) for (const [x, y] of piece.points) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  }
  console.log(`${label}: extent of the paper over the whole fold and unfold: x ${b[0].toFixed(1)}..${b[2].toFixed(1)}, y ${b[1].toFixed(1)}..${b[3].toFixed(1)} (viewBox is 0..24)`);
}
