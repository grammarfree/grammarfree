#!/usr/bin/env node
// pnpm beta: cut the next numbered beta from what is on GitHub's main.
//
// It tags origin/main as v<package.json version>-beta.<N+1> and pushes that tag. Nothing is
// committed. The tag starts .github/workflows/beta-release.yml, which builds the zip, publishes
// it as its own pre-release, and points the rolling `beta` download at it.
//
//   pnpm beta            cut and push the next beta
//   pnpm beta --dry-run  print what it would tag, change nothing
import { execFileSync } from 'node:child_process';

const dry = process.argv.includes('--dry-run');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const fail = (msg) => {
  console.error(`pnpm beta: ${msg}`);
  process.exit(1);
};

const remote = 'origin';
const url = git('remote', 'get-url', remote);
if (!/[:/]grammarfree\/grammarfree(\.git)?$/.test(url)) fail(`${remote} is ${url}, not grammarfree/grammarfree.`);

git('fetch', '--quiet', remote, 'main');
const sha = git('rev-parse', `${remote}/main`);
const { version } = JSON.parse(git('show', `${remote}/main:package.json`));
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`package.json on main has version "${version}"; it must be plain x.y.z.`);

// Tags as GitHub has them, so local leftovers never skew the number. Annotated tags list twice;
// the `^{}` line carries the commit.
const remoteTags = new Map();
for (const line of git('ls-remote', '--tags', remote, `v${version}*`).split('\n').filter(Boolean)) {
  const [commit, ref] = line.split('\t');
  const name = ref.replace('refs/tags/', '');
  if (name.endsWith('^{}')) remoteTags.set(name.slice(0, -3), commit);
  else if (!remoteTags.has(name)) remoteTags.set(name, commit);
}
if (remoteTags.has(`v${version}`)) {
  fail(`v${version} is already released. Raise the version in package.json in a pull request, then cut betas of the next one.`);
}
const betaRe = new RegExp(`^v${version.replaceAll('.', '\\.')}-beta\\.(\\d+)$`);
const betas = [...remoteTags].filter(([name]) => betaRe.test(name));
const here = betas.filter(([, commit]) => commit === sha).map(([name]) => name);
if (here.length) fail(`main (${sha.slice(0, 7)}) is already ${here.join(', ')}. Merge something new first.`);
const numbers = betas.map(([name]) => Number(betaRe.exec(name)[1]));

const tag = `v${version}-beta.${Math.max(0, ...numbers) + 1}`;
const subject = git('log', '-1', '--format=%s', sha);
console.log(`${tag} ← ${sha.slice(0, 7)} ${subject}`);
if (dry) {
  console.log('Dry run: nothing tagged or pushed.');
  process.exit(0);
}

git('tag', '-a', tag, sha, '-m', `grammarfree ${tag.slice(1)}`);
try {
  git('push', '--quiet', remote, `refs/tags/${tag}`);
} catch (e) {
  git('tag', '-d', tag);
  fail(`could not push ${tag}; the local tag was removed.\n${e.stderr ?? e.message}`);
}
console.log(`Pushed ${tag}. GitHub Actions builds it now:`);
console.log('  https://github.com/grammarfree/grammarfree/actions/workflows/beta-release.yml');
console.log(`  https://github.com/grammarfree/grammarfree/releases/tag/${tag}`);
