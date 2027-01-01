# grammarfree

A Chrome extension (WXT, Preact, Manifest V3) that underlines spelling, grammar and style as people type, using Harper on the device and an AI provider the user picks. The repo also holds its public website.

## Commands

- Setup: `mise install && pnpm install`. The postinstall step runs `wxt prepare`, which a fresh checkout needs before the type check.
- Check (run before handoff): `mise run check`. It runs both type checks, the tests, the extension build and the site build.
- Extension: `pnpm build`, then load `.output/chrome-mv3` unpacked in chrome://extensions. Press reload on its card after each rebuild, then reload the test page.
- Test build for agents: `pnpm build:test` writes to `.output/chrome-mv3-test` and adds a reload hook that store builds never contain. Once that build is loaded, a page on localhost or a `*.local` host can reload grammarfree with `window.postMessage({ source: 'grammarfree-dev', type: 'reload' }, '*')`. Wait a second, then reload the page. The first load of a test build still needs the reload button on the card.
- Site: `pnpm build:site` stages `site/` partials, tokens, fonts, stills and bundles (`buddy.js`, `buddy-lab.js`) into `.output/site`. Serve it with `pnpm site:dev` (http://127.0.0.1:4173) or `mise run site` (https://grammarfree-site.local). Both run locally, with no Cloudflare credentials.
- Toolbar icons for the store and manifest: `pnpm icons`.
- Buddy measurements: `pnpm buddy:measure` prints what the product's buddy does (fold timings, hand-offs) from the engine, with no browser. `pnpm buddy:sweep` photographs it in headless Chromium and checks the pixels. See Verify, Buddy.

## Verify

Click through the running site. Passing tests do not show that a page works.

### Site

1. Local preview needs no Cloudflare credentials. `pnpm site:dev` stages `.output/site` and serves it. It prints `GRAMMARFREE_SITE_URL` (default `http://127.0.0.1:4173`). `mise run site` serves the same staged directory through Portless at `https://grammarfree-site.local`.
2. On a pull request, open the preview URL in the sticky comment the Site workflow updates. The comment's logical id is `preview-comment`, so the same comment changes on each push.
3. Open `/`, `/start`, `/try`, `/privacy`, and an unknown path. The unknown path is `site/404.html`. `/start.html` redirects to `/start`, which is how the deployed site serves the same page.

### Extension

1. `pnpm test:ext` is required for any content-script, UI, rewrite or underline change. It builds `.output/chrome-mv3-test`, serves the site on 127.0.0.1:4179, launches its own throwaway Chrome profile with the extension loaded (never your Chrome Default profile), waits for the service worker, opens `/try`, types a misspelling, waits for Harper underlines, tries the harder kinds of field (`scripts/test-ext-fields.mjs`: a CKEditor stand-in, a frame that grows, a right-clicked search box, Spanish), checks with a stand-in AI server on this computer (`scripts/test-ext-ai.mjs`), accepts and undoes a fix in real editors (`scripts/test-ext-editors.mjs`), reloads the extension under an open page as an update does (`scripts/test-ext-updated.mjs`), and fails on any `pageerror`, uncaught exception or `console.error` from the extension, printing message and stack. No AI key needed.
2. The browser must honour `--load-extension`. Branded Google Chrome 137+ does not, so the runner never uses it. It looks for `GF_EXT_CHROMIUM`, then Playwright's Chromium (`pnpm exec playwright-core install chromium`), then Chrome for Testing in `.cache/browsers`. Other knobs: `GF_EXT_SKIP_BUILD=1`, `GF_EXT_HEADED=1`, `GF_EXT_PORT`.
3. `pnpm test:ext:selftest` runs the same runner against a fixture whose content script throws and expects failure. Run it after changing the runner.
4. Do not say the extension was tested unless `pnpm test:ext` passed. If it cannot run (no suitable browser), say so.
5. The real editors (a plain contenteditable, ProseMirror, Lexical, Slate, Quill, CKEditor 5) are fixtures in `tests/fixtures/editors/`, bundled in memory for the test. Their libraries are exact-pinned devDependencies: never import one from `src/`, `entrypoints/` or `site/` (CKEditor 5 is GPL). An editor grammarfree does not work in yet is listed in `KNOWN` in `scripts/test-ext-editors.mjs` with its exact failure and its issue. The run fails when that editor starts to pass, so the fix takes it off the list in the same change.
6. Visual buddy work still needs a click-through: load `.output/chrome-mv3-test` unpacked, reload grammarfree with `window.postMessage({ source: 'grammarfree-dev', type: 'reload' }, '*')` on a local host, and exercise `/try` and the sticky site preview.

### Buddy

The buddy's contracts are tests, and its pixels are measured by a script. Use both for any change under `src/ui/buddy` or to `src/ui/Buddy.tsx`.

1. `pnpm test` runs the contracts. `tests/buddy-product.test.ts` plays what the extension and the site play (a mood is set and the real fold player runs at 60 frames a second) and checks every hand-off between the flat note and a fold, the pad, the face and its props, and that each state is shown for as long as its animation takes. The hand-offs are replayed at 20 frames a second too. `tests/buddy-dom.test.ts` holds what the engine writes against the parts `Buddy.tsx` mounts. `tests/fold-continuity.test.ts` scrubs the lab's models.
2. A contract the product does not meet yet is an expected failure: `it.fails`, with `[known failure: package N]` in its name and the audit package that fixes it (`docs/audits/buddy-2026-11-13/report.md`). The suite fails when such a test starts to pass, so the fix turns it into a plain `it` in the same change. Do not delete one to get a green run.
3. `pnpm buddy:measure` prints the numbers behind those tests for each scenario (`pnpm buddy:measure done mistake` for some, `--steps` to count the steps in each model's drawing).
4. `pnpm buddy:sweep` builds and serves the site, then photographs the buddy in headless Chromium: every model scrubbed through its folds in the lab, the product's changes of mood filmed frame by frame under a paused clock (on the lab's stage and on the home page's own buddy), every mood held still at full and corner sizes, and the extension's corner buddy on `/try` when `.output` holds a build. It writes `.output/buddy-sweep/<label>/report.md`, CSVs, frames and contact sheets, and exits non-zero on a failed check. Known failures are listed in `KNOWN` at the top of `scripts/buddy-sweep.ts`, with the same rule as the tests.
5. Before and after a visual change: `pnpm buddy:sweep --label before` on the base, `pnpm buddy:sweep --label after` on the change, then `pnpm buddy:sweep --compare before after`: it lists every check of the two runs side by side, lays each hand-off's film sheet from one run above the other's, and counts the pixels that differ in the stills and the scrubs. Read the sheets under `strips/`; a passing check does not show that a fold looks right.
6. The sweep never opens a window. It uses Playwright's Chromium (`pnpm exec playwright-core install chromium-headless-shell`, and `chromium` for the extension part) or the binary in `GF_BUDDY_CHROMIUM`. `--base <url>` measures a deployed preview instead of this checkout.

## Site deploy

Alchemy deploys the public site only (`alchemy.run.ts`, `Cloudflare.Website.StaticSite`, assets-only: no Worker script). The Chrome extension is not an Alchemy resource. `release.yml` still builds and submits the extension; the Site workflow does not read the Chrome Web Store secrets.

- Alchemy uploads `.output/site`, a copy of `site/` made by `scripts/stage-site.mjs` after `pnpm build:site`. Destroy deletes that outdir, never `site/`.
- `pnpm site:deploy` runs `alchemy deploy` for the current stage (`live_$USER` unless `--stage` or `ALCHEMY_STAGE` is set). `pnpm site:destroy` tears that stage down.
- `.github/workflows/site.yml` deploys stage `pr-<number>` on a pull request and stage `prod` on a push to `main`. Closing or merging the pull request runs `alchemy destroy` for the preview stage. That job refuses to destroy `prod`.
- Repository secrets, names only: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs Workers Scripts Write and Secrets Store Write on that account. Alchemy keeps stage state in its Cloudflare state store, and reading that store back in CI needs Secrets Store Write. The preview comment uses the Actions `GITHUB_TOKEN`; do not create a repository secret under that name. Values stay out of the repo (`.env.example` lists the names). Until the two Cloudflare secrets exist, the workflow skips deploy and teardown and says so in the run summary.

```sh
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID
```

## Layout

- `entrypoints/`: the worker (`background.ts`), the content script, and the popup, options and welcome pages.
- `src/core/`: settings, AI providers, the check engine and Harper.
- `src/content/`: everything drawn inside web pages: underlines, cards and the buddy's placement.
- `src/ui/`: shared components and the buddy (`src/ui/buddy/`), which also draws the toolbar icon (`icon.ts`).
- `src/pages/`: shared code for the extension's own pages.
- `site/`: the public website, which doubles as a test page for the extension.
- `store/` and `docs/distribution.md`: the Chrome Web Store listing and the release steps.
- `tests/`: vitest suites. `tests/helpers/` holds the buddy's frame reader and the product scenarios the buddy suites and scripts share.
- `scripts/`: build helpers and the buddy's measuring tools (`buddy-measure.ts`, `buddy-sweep.ts`).

## Conventions

- The buddy is one engine. A change to its face or rig also updates `src/ui/buddy/icon.ts`, `.output/site/buddy.js` (`pnpm build:site`) and the still buddies in the site's HTML (`pnpm site:buddies` and build-time staging), which show before `buddy.js` loads.
- The buddy's paper is paper. The face is printed on the front of the note, and shows on the flat note and the folds that keep it (grip, tucked, droop); a fold with no face (the crane, the fan, every model of the lab's) is made from the note's back and never shows one, not even for a frame. The pad never fades: it squares up under the note and is taken away there. The sheet is recut from one model to another only while it lies flat or, as it turns over, at the instant it is edge-on, and that frame changes nothing on screen. `tests/buddy-product.test.ts` enforces these.
- Check UI changes in Chrome with the unpacked build; passing tests do not show that a page works.
- The product name is always lowercase: grammarfree.

## Remote agents

- `@claude` in an issue, issue comment, PR comment or PR review comment runs the Claude Code GitHub Action (`.github/workflows/claude.yml`) on a GitHub runner. It can edit, push and comment, and it only responds to the owner, members and collaborators.
- `@codex` is also connected, for reviews.

## Decisions

Read docs/decisions/README.md before changing architecture, data, auth or release setup.

## Release

- Beta: `pnpm beta` tags origin/main as `vX.Y.Z-beta.N` (X.Y.Z from `package.json`) and pushes only that tag. `beta-release.yml` builds it with `GF_VERSION_NAME`, publishes it as its own pre-release and points the `beta` download that /start links to at it. Pushing a tag needs the owner's go-ahead.
- Stable: set the version with `pnpm version`, then push a matching `vX.Y.Z` tag. `release.yml` builds the zip, attaches it to a GitHub Release and submits it to the Chrome Web Store. After a stable release, raise `package.json` in a pull request before the next beta.
- Details in docs/distribution.md; the reasons in docs/decisions/0006-numbered-betas.md.
