// Pixel sweep: hold a model in Still mode, drag the toolbar scrubber 0..1000 and diff consecutive frames.
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { open, BASE, stage, setSlider } from './lib.mjs';
const [outDir, stepArg, ...poses] = process.argv.slice(2);
const STEP = Number(stepArg);
const { browser, page } = await open({ dpr: 1 });
for (const pose of poses) {
  const dir = `${outDir}/${pose}`;
  fs.mkdirSync(dir, { recursive: true });
  await page.goto(`${BASE}/buddy-lab?pose=${pose}&fold=0&motion=still`);
  await page.waitForSelector('[data-testid=stage] svg.gf-buddy');
  await page.waitForTimeout(300);
  const box = await stage(page).boundingBox();
  let prev = null;
  const rows = [];
  for (let v = 0; v <= 1000; v += STEP) {
    await setSlider(page, v);
    const buf = await page.screenshot({ clip: box });
    fs.writeFileSync(`${dir}/${String(v).padStart(4, '0')}.png`, buf);
    const img = PNG.sync.read(buf);
    if (prev) {
      let changed = 0, sum = 0, big = 0;
      const a = prev.data, b = img.data;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
        if (d > 8) changed++;
        if (d > 60) big++;
        sum += d;
      }
      rows.push({ v, changed, big, sum });
    }
    prev = img;
  }
  fs.writeFileSync(`${dir}/diff.csv`, 'slider,changed,big,sum\n' + rows.map((r) => `${r.v},${r.changed},${r.big},${r.sum}`).join('\n'));
  // Spikes: a step whose change is far above its neighbours (a pop), or a dead step between moving ones (a hold).
  const med = (xs) => xs.slice().sort((p, q) => p - q)[Math.floor(xs.length / 2)] ?? 0;
  const spikes = [];
  for (let i = 0; i < rows.length; i++) {
    const near = rows.slice(Math.max(0, i - 4), i).concat(rows.slice(i + 1, i + 5)).map((r) => r.sum);
    const m = med(near);
    if (rows[i].sum > 2.5 * m + 40000) spikes.push(`${rows[i].v}:x${(rows[i].sum / (m || 1)).toFixed(1)}(sum ${rows[i].sum}, big ${rows[i].big})`);
  }
  console.log(pose, 'frames', rows.length + 1, 'spikes', spikes.join(' ') || 'none');
}
await browser.close();
