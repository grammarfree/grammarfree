# Distribution

How grammarfree reaches testers and stays up to date. Written for the owner.

## Recommendation

Publish the private beta as a Private item on the Chrome Web Store, and release by pushing a git tag.

- Testers get a normal install button. Chrome checks the store every few hours and installs each approved version without any action from them.
- Who can install is a dashboard setting. Private means only the Google accounts you list, or members of a Google Group you manage. Moving to Unlisted or Public later changes that one setting; the extension ID, the testers' installs and the release flow stay the same.
- A release is `git tag` plus `git push`. GitHub Actions tests, builds, attaches the zip to a GitHub Release and submits it to the store.

Costs: a one-time developer registration fee, and a review of every version. Google says most reviews finish within a few days and some take weeks. New developers, new extensions and broad host access slow reviews, and grammarfree's content script runs on all sites. Plan on days, not minutes, between a tag and testers getting the version.

## Why not host it yourself

- Chrome on Windows and macOS refuses extensions installed from outside the Web Store. A self-hosted update URL only works on devices an administrator manages with a Chrome policy.
- Load unpacked works on any machine, but it needs developer mode, shows a warning each time Chrome starts, and never updates. Every tester would download each build and press reload.

Both are fine for your own machine while developing. Neither is a beta channel.

## One-time setup

1. Register at the [developer dashboard](https://chrome.google.com/webstore/devconsole). Use an email you will keep: Google does not let you change it later. Pay the one-time fee. Turn on 2-step verification for that Google account; the store requires it to publish.
2. Host a privacy policy at a public URL. The dashboard requires one because the extension sends the user's text to a provider. Host the site and use its privacy page, [site/privacy.html](../site/privacy.html), after filling in the contact and effective date. The Site workflow deploys `site/` with Alchemy; once `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, the `prod` stage's URL is that public URL (AGENTS.md). The extension release does not deploy the site.
3. Build the first zip with `pnpm zip`. It lands at `.output/grammarfree-<version>-chrome.zip`.
4. In the dashboard, choose Add new item and upload the zip. Then fill the three tabs from [store/listing.md](../store/listing.md):
   - Store listing: description, category, screenshots, icon.
   - Privacy practices: purpose, permission justifications, data use, policy URL.
   - Distribution: set Visibility to Private and Regions to all. Add testers under the account's trusted testers list, or add a Google Group you manage.
5. Submit the first version by hand and wait for approval. Copy the extension ID from the item's address, and send testers the item's store link. They must open it signed in to a listed Google account.
6. Create API access:
   1. In Google Cloud, create or pick a project and enable the Chrome Web Store API.
   2. Create a service account. It needs no roles.
   3. Create a JSON key for it and download it.
   4. In the dashboard, open Account and add the service account's email.
   5. Read your publisher ID from Publisher, Settings in the dashboard.
7. Create the GitHub repository and push the code. Then create the protected environment that holds the store credentials, before any release tag runs: a workflow that names a missing environment makes GitHub [create it with no protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). These commands limit it to tags that match `v*.*.*`, and also repair one that GitHub created:

   ```sh
   gh api -X PUT repos/grammarfree/grammarfree/environments/chrome-web-store \
     -F 'deployment_branch_policy[protected_branches]=false' \
     -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api -X POST repos/grammarfree/grammarfree/environments/chrome-web-store/deployment-branch-policies \
     -f name='v*.*.*' -f type=tag
   # Must print exactly one line: tag v*.*.*
   gh api repos/grammarfree/grammarfree/environments/chrome-web-store/deployment-branch-policies \
     --jq '.branch_policies[] | "\(.type) \(.name)"'
   ```

   Then add the four secrets to that environment. The first two commands prompt for the value, so nothing lands in shell history:

   ```sh
   gh secret set CHROME_EXTENSION_ID --env chrome-web-store -R grammarfree/grammarfree
   gh secret set CHROME_PUBLISHER_ID --env chrome-web-store -R grammarfree/grammarfree
   jq -r .client_email service-account.json | gh secret set CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL --env chrome-web-store -R grammarfree/grammarfree
   jq -r .private_key service-account.json | gh secret set CHROME_SERVICE_ACCOUNT_PRIVATE_KEY --env chrome-web-store -R grammarfree/grammarfree
   ```

   Never leave out `--env`. Without it the value becomes a repository secret, which any branch can read by editing a workflow file. `gh secret list -R grammarfree/grammarfree` must show no `CHROME_` name; if it does, delete it (`gh secret delete <name> -R grammarfree/grammarfree`) and replace the service account key.

   The environment keeps branches out, not people who can push tags: a `v*.*.*` tag on an unreviewed commit runs that commit's own copy of the workflow. The pattern also matches beta tags such as `v1.2.3-beta.4`; `beta-release.yml` never names the environment, and `release.yml` stops at its tag check for one. To close the gap, add yourself as a [required reviewer](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#required-reviewers) on the environment. Each submit, and each credentials check, then waits for your approval.

   The private key needs real line breaks, which `jq -r` gives it. Keep the JSON key in your password manager and delete the file from disk.
8. Check the credentials without uploading anything: in GitHub, open Actions, Release, Run workflow, pick a release tag under "Use workflow from", and leave Dry run ticked. It calls the store's status endpoint and stops. A run from a branch, `main` included, only tests and builds. Before the first release tag exists, `pnpm submit:dry-run` checks the same values from `.env.submit` on your own machine.

Until the secrets exist, the release workflow still builds and creates the GitHub Release. It skips the store step and says so in the run summary.

## Betas

Until the store item exists, testers install betas by hand from GitHub. Every beta has a number, `X.Y.Z-beta.N`, and its own GitHub pre-release that never changes after it is published. X.Y.Z is the stable version it leads up to, the one in `package.json` on main.

Cut one when main has something worth testing:

```sh
pnpm beta --dry-run   # prints the tag it would make, e.g. v0.1.0-beta.3 ← 1a2b3c4 feat: …
pnpm beta             # tags origin/main with it and pushes only the tag
```

`scripts/beta.mjs` reads the version from `origin/main`, counts the beta tags already on GitHub and tags the next number. It commits nothing and never touches your branch. It refuses when main already carries a beta tag, and when `vX.Y.Z` is already released.

The tag starts `.github/workflows/beta-release.yml`, which:

1. Checks the tag is `vX.Y.Z-beta.N`, matches `package.json` and is on main.
2. Runs the browser test (`ext-e2e.yml`, the same as `pnpm test:ext`) on the tagged commit. If it fails, nothing is built or published.
3. Runs typecheck and tests, then `pnpm zip` with `GF_VERSION_NAME=X.Y.Z-beta.N`. `wxt.config.ts` puts that in the manifest's `version_name`, which Chrome shows on the extensions page; `version` stays `X.Y.Z`.
4. Publishes the pre-release `vX.Y.Z-beta.N` with `grammarfree-X.Y.Z-beta.N-chrome.zip`. The first beta of a version opens its notes with CHANGELOG.md's Unreleased section; every beta lists the pull requests merged since the previous one.
5. Moves the `beta` tag and its release to the newest published beta and uploads that zip again as `grammarfree-beta-chrome.zip`. It never moves the link to an older beta, and a re-run leaves a published beta's zip and notes as they were. That fixed link, `releases/download/beta/grammarfree-beta-chrome.zip`, is the download button on /start.

A beta install checks GitHub once a day (`src/core/updates.ts`) and shows a quiet banner when a newer beta or a stable release is out. A stable install only hears about stable releases.

After a stable `vX.Y.Z` ships, raise `package.json` (`pnpm version minor --no-git-tag-version`, or patch) in a pull request before the next beta. `pnpm beta` refuses until you do, because a beta of a version that is already out would sort below it.

## Releasing

```sh
pnpm version patch -m "chore: release %s"   # or minor, or major
git push --follow-tags
```

`pnpm version` raises the version in `package.json`, commits, and creates an annotated tag such as `v0.1.1`. The push triggers `.github/workflows/release.yml`, which:

1. Fails if the tag differs from the `package.json` version, or if the version is not plain `x.y.z`. The store rejects pre-release suffixes.
2. Runs the browser test (`ext-e2e.yml`, the same as `pnpm test:ext`) on the tagged commit. If it fails, nothing is built, released or submitted.
3. Installs from the lockfile, then runs typecheck and tests.
4. Runs `pnpm zip`.
5. Attaches `grammarfree-<version>-chrome.zip` to a GitHub Release for that tag.
6. Submits the zip to the store with the credentials above.

Chrome shows the new version to testers after review. Follow progress with `pnpm submit:status` or in the dashboard.

Every version number must be higher than the last one uploaded. The store rejects a repeat.

If something goes wrong:

- A wrong tag that nothing has submitted yet: delete it locally and on GitHub (`git tag -d v0.1.1`, `git push origin :refs/tags/v0.1.1`), fix the version, and tag again.
- The submit step failed after the release was created: fix the cause, open Actions, Release, Run workflow, pick the tag under "Use workflow from", untick Dry run. It replaces the zip on the release and submits again.
- The store refuses the upload because a version is already in review: wait for the review, or cancel the submission in the dashboard, then run it again.
- You want to approve the timing yourself: run the workflow from the tag with Publish type set to `STAGED_PUBLISH`. Chrome approves the version and holds it until you press Publish in the dashboard.

## Promoting to a wider audience

1. Finish the public parts of the listing: screenshots, the optional promo tiles, and a description without the beta notice. Add a homepage and a support URL.
2. In the dashboard's Distribution tab, change Visibility to Unlisted (anyone with the link) or Public (searchable), save, and submit.
3. Publish that submission by hand once. The API publishes with the item's current visibility, and it refuses until you have published manually with the new setting.
4. Go back to pushing tags.

The workflow cannot change visibility, so a tag can never make the beta public by accident.

## Scripts

`pnpm zip` was already there. These three are new, and each exists because the release flow uses it.

| Script | What it does |
| --- | --- |
| `pnpm submit` | Uploads `.output/grammarfree-<version>-chrome.zip` and submits it for review, using Chrome Web Store API v2. The workflow runs this. It pins `--chrome-api-version v2` because the tool still defaults to the v1.1 API, which Google shut down on 15 October 2026. |
| `pnpm submit:dry-run` | Builds the zip, then runs `pnpm submit` with `DRY_RUN=true`. It checks your credentials and the item, and uploads nothing. |
| `pnpm submit:status` | Prints the published and in-review state of the item. |

All three read `CHROME_EXTENSION_ID`, `CHROME_PUBLISHER_ID`, `CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL` and `CHROME_SERVICE_ACCOUNT_PRIVATE_KEY` from the environment. Locally they also read `.env.submit` in the repository root, which is gitignored. `pnpm exec wxt submit init` writes that file by asking for each value. Prefer releasing through a tag; run `pnpm submit` by hand only when the workflow cannot. The submit scripts use POSIX shell syntax, so on Windows run them from Git Bash or WSL.

## What never to do

- Never commit or paste the service account key, the `.env.submit` file or any of the four secrets into a repository, issue, pull request or chat. `.gitignore` blocks `.env.submit`, `.env`, `.env.*` and `service-account*.json`. If a key leaks, delete it in Google Cloud under the service account's keys, create a new one and update the secrets in the `chrome-web-store` environment.
- Never switch the item to Public to make testing easier. Add the tester to the trusted list or to the Google Group.
- Never move or reuse a tag after a version has gone to the store. Bump the version and tag again. The same goes for a numbered beta: cut the next number instead of moving one. Only the workflow moves the `beta` tag.
- Never add a permission, a new network destination, remote code or analytics without first updating the privacy tab and the policy. Mismatches get items rejected or taken down. A new permission also disables the extension for existing users until they accept it.
- Never upload a zip built on your own machine for a release. Build from the tag so the GitHub Release matches what shipped.
