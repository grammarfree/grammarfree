import { BuddyMotion, describe, CRANE_FOR, FAN_FOR } from '/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/character';
import type { Mood } from '/home/hayden/.t3/worktrees/grammarfree-fleet/fleet-hw9tbarq74-ccafd632cfe56364/src/ui/buddy/clips';

const DT = 1 / 60;
function run(label: string, start: Mood, script: [number, (m: BuddyMotion) => void][], secs: number, calm = false) {
  const m = new BuddyMotion({ mood: start, seed: 7, calm });
  for (let i = 0; i < 240; i++) m.step(DT); // settle the intro
  let t = 0;
  const events: string[] = [];
  let lastPose = m.pose.paper.name, lastRest = m.fold.resting, lastFace = m.pose.face >= 0.99;
  let maxClock = 0;
  const queue = [...script];
  for (let i = 0; i < secs * 60; i++) {
    while (queue.length && queue[0]![0] <= t + 1e-9) { queue.shift()![1](m); events.push(`${t.toFixed(2)}s action`); }
    const p = m.step(DT);
    t += DT;
    const sum = m.fold.clock.reduce((a, b) => a + b, 0) / Math.max(1, m.fold.clock.length);
    if (p.paper.name !== 'flat') maxClock = Math.max(maxClock, sum);
    if (p.paper.name !== lastPose) { events.push(`${t.toFixed(2)}s paper -> ${p.paper.name}`); lastPose = p.paper.name; }
    if (m.fold.resting !== lastRest) { events.push(`${t.toFixed(2)}s ${m.fold.resting ? 'RESTING in ' + m.fold.current : 'moving'} (mean clock ${sum.toFixed(2)})`); lastRest = m.fold.resting; }
    const face = p.face >= 0.99;
    if (face !== lastFace) { events.push(`${t.toFixed(2)}s face ${face ? 'fully back' : 'starts to go'}`); lastFace = face; }
  }
  console.log(`\n== ${label}\n  ` + events.join('\n  '));
}
console.log('CRANE_FOR', CRANE_FOR, 'FAN_FOR', FAN_FOR);
run('clear -> done (crane), left alone', 'clear', [[0, (m) => m.setMood('done')]], 14);
run('clear -> done, then a mistake arrives 4.5s later (crane folded)', 'clear', [[0, (m) => m.setMood('done')], [4.5, (m) => m.setMood('surprised')]], 14);
run('clear -> done, then a mistake arrives 2s later (mid fold)', 'clear', [[0, (m) => m.setMood('done')], [2, (m) => m.setMood('surprised')]], 12);
run('surprised -> clear (cheer, fan)', 'surprised', [[0, (m) => m.setMood('clear')]], 8);
run('clear -> checking (grip) -> clear', 'clear', [[0, (m) => m.setMood('checking')], [3, (m) => m.setMood('clear')]], 6);
run('clear -> asleep (half) -> clear', 'clear', [[0, (m) => m.setMood('asleep')], [3, (m) => m.setMood('clear')]], 6);
run('checking -> error (grip to droop)', 'checking', [[0, (m) => m.setMood('error')]], 5);
run('checking -> done (grip to crane)', 'checking', [[0, (m) => m.setMood('done')]], 12);
run('calm: clear -> done', 'clear', [[0, (m) => m.setMood('done')]], 14, true);
