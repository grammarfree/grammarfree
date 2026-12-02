import * as Cloudflare from '@alchemy.run/cloudflare';
import * as GitHub from '@alchemy.run/github';
import * as Alchemy from 'alchemy';
import * as Output from 'alchemy/Output';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

// Config.number treats '' as a parse failure rather than an absent pull request.
// Pushes to main, and a local shell, leave PULL_REQUEST empty.
if (!process.env.PULL_REQUEST?.trim()) {
  delete process.env.PULL_REQUEST;
}

/**
 * Public site only. The Chrome extension is packaged and submitted by
 * release.yml; it is not an Alchemy resource and this stack does not read
 * the Chrome Web Store secrets.
 *
 * site/ holds the sources only. `pnpm build:site` stages them into
 * .output/site (gitignored): shared partials filled in, the extension's
 * tokens and fonts copied in, buddies drawn, and buddy.js and buddy-lab.js
 * bundled there. Deploy uploads that directory, so destroy can delete its
 * outdir without touching the sources. Local preview does not run this
 * stack: `pnpm site:dev` and `mise run site` serve the same staged files
 * with no Cloudflare credentials.
 */
export default Alchemy.Stack(
  'grammarfree-site',
  {
    providers: Layer.mergeAll(Cloudflare.providers(), GitHub.providers()),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage;
    const site = yield* Cloudflare.Website.StaticSite('Site', {
      // Stages site/ into .output/site and bundles the buddy there. Production
      // omits the dev-only buddy lab (buddy-lab.html + buddy-lab.js); PR previews
      // keep it for visual review. Alchemy deletes its outdir on destroy, so the
      // outdir must never be site/. Alchemy runs the command without a shell, so
      // chaining lives in the package script rather than here.
      command: stage === 'prod' ? 'pnpm site:stage:prod' : 'pnpm site:stage',
      outdir: '.output/site',
      ...(stage === 'prod'
        ? {
            domain: {
              name: 'grammarfree.co',
              aliases: ['www.grammarfree.co'],
            },
          }
        : {}),
      dev: {
        command: 'pnpm site:dev',
        url: 'http://127.0.0.1:4173',
      },
      memo: {
        include: [
          'site/**',
          'src/site/**',
          // The buddy and the lab the site bundles come from these.
          'src/ui/**',
          'src/lab/**',
          'src/pages/base.css',
          // The fonts and the staging step the site is built with.
          'public/fonts/**',
          'scripts/stage-site.mjs',
          'site.vite.config.ts',
          'package.json',
        ],
        lockfile: true,
      },
      // Pages link to clean paths such as /start. auto-trailing-slash serves
      // start.html there and redirects /start.html to it.
      assets: {
        htmlHandling: 'auto-trailing-slash',
        notFoundHandling: '404-page',
      },
      compatibility: {
        date: '2026-11-05',
      },
      // Assets-only: no Worker script is uploaded. Logs and traces are on
      // for when Cloudflare records them; static asset hits do not invoke a Worker.
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: true },
        traces: { enabled: true },
      },
    });

    // GITHUB_ACTIONS is set in GitHub Actions. PULL_REQUEST is set by the
    // site workflow for preview deploys, so this comment updates in place
    // for the life of the pull request. Prod deploys leave it unset.
    const github = yield* GitHub.GitHubEnv;
    if (github?.pr) {
      yield* GitHub.Comment('preview-comment', {
        owner: github.owner,
        repository: github.repository,
        issueNumber: github.pr,
        body: Output.interpolate`
          ## grammarfree site preview

          **URL:** ${site.url}

          Built from \`${github.sha.slice(0, 7)}\`.

          This comment stays on the pull request and updates on each push. Closing or merging the pull request destroys the preview stage.
        `,
      });
    }

    return { url: site.url };
  }),
);
