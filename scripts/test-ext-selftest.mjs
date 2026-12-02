// Proves the runner fails when a content script throws: runs it against tests/fixtures/crash-ext
// and expects a non-zero exit whose output carries the thrown message.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const r = spawnSync('node', ['scripts/test-ext.mjs'], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, GF_EXT_DIR: 'tests/fixtures/crash-ext', GF_EXT_SELFTEST: '1' },
});
const out = `${r.stdout}${r.stderr}`;
if (r.status !== 0 && out.includes('intentional content-script crash')) {
  console.log('test:ext:selftest OK: the runner fails on a content-script crash and prints it');
} else {
  console.error(`test:ext:selftest FAILED (exit ${r.status}); the runner did not report the crash.\n${out}`);
  process.exit(1);
}
