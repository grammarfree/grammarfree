// Stages the website into a temporary directory and serves it, as `pnpm build:site` and
// `pnpm site:dev` do, without touching .output/site. The bundles (buddy.js, buddy-lab.js) come
// from vite and are not built here; tests that need them read .output/site.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface StagedSite {
  dir: string;
  base: string;
  stop(): Promise<void>;
}

export async function stageAndServe(options: { noLab?: boolean } = {}): Promise<StagedSite> {
  const dir = mkdtempSync(join(tmpdir(), 'gf-site-'));
  const args = ['scripts/stage-site.mjs', '--out', dir, ...(options.noLab ? ['--no-lab'] : [])];
  execFileSync(process.execPath, args, { stdio: 'pipe' });
  const server: ChildProcess = spawn(process.execPath, ['scripts/serve-site.mjs'], {
    env: { ...process.env, PORT: '0', SITE_DIR: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = await new Promise<string>((resolve, reject) => {
    server.once('error', reject);
    server.stdout!.on('data', (data) => {
      const url = /GRAMMARFREE_SITE_URL=(\S+)/.exec(String(data));
      if (url?.[1]) resolve(url[1]);
    });
    server.once('exit', (code) => reject(new Error(`site server exited: ${code}`)));
  });
  return {
    dir,
    base,
    async stop() {
      if (server.exitCode === null) {
        const stopped = once(server, 'exit');
        server.kill();
        await stopped;
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
