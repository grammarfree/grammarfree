import { BuddyMotion } from '/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/character';
const DT = 1 / 60;
for (const after of ['clear', 'checking', 'surprised'] as const) {
  const m = new BuddyMotion({ mood: 'clear', seed: 7 });
  for (let i = 0; i < 240; i++) m.step(DT);
  m.setMood('done');
  let t = 0, peak = 0, peakSteps = '', faceBack = -1, flatAt = -1, done = false;
  for (let i = 0; i < 12 * 60; i++) {
    if (!done && t >= 2.6) { m.setMood(after); done = true; }
    const p = m.step(DT); t += DT;
    if (p.paper.name === 'crane') { const s = m.fold.clock.reduce((a, b) => a + b, 0); if (s > peak) { peak = s; peakSteps = m.fold.clock.map((c) => c.toFixed(2)).join(' '); } }
    if (done && faceBack < 0 && p.face >= 0.99) faceBack = t;
    if (done && flatAt < 0 && p.paper.name !== 'crane' && m.fold.resting) flatAt = t;
  }
  console.log(`done for 2.6s (the product's DONE_FOR) then ${after}: furthest fold reached = steps [${peakSteps}] of 5 (sum ${peak.toFixed(2)}); face back at ${faceBack.toFixed(2)}s; resting in next pose at ${flatAt.toFixed(2)}s`);
}
