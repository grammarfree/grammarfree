<img src="assets/icon.svg" width="64" height="64" alt="">

# grammarfree

A calm, bring-your-own-AI writing assistant for Chrome. No account, no server, no telemetry: spelling and grammar run on your own computer with [Harper](https://writewithharper.com), and optional clarity, tone and rewrite suggestions go straight from your browser to the AI provider you pick.

**Website:** [grammarfree.co](https://grammarfree.co) · **Releases:** [github.com/grammarfree/grammarfree/releases](https://github.com/grammarfree/grammarfree/releases) · **Support:** [support@grammarfree.co](mailto:support@grammarfree.co)

---

## Install

### Option 1: GitHub Releases (available now)
1. Download the latest `grammarfree-*-chrome.zip` from [Releases](https://github.com/grammarfree/grammarfree/releases/latest) and unzip it to a folder you keep.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

**Updates:** Manual GitHub installs check `api.github.com/repos/grammarfree/grammarfree/releases/latest` at most once a day (sending no writing, settings or identifier) and show a quiet notice in the toolbar popup and Settings whenever a newer stable release ships. Replace the folder contents with the new zip and click the reload button on grammarfree's card in `chrome://extensions`.

### Option 2: Chrome Web Store
grammarfree is in review on the Chrome Web Store. Once live, Chrome handles installation and automatic updates silently (Store installs never query GitHub for updates).

---

## What it does

- **Underlines as you type** in text areas, text inputs and rich editors, each kind with its own colour and hand-drawn stroke: a squiggle for correctness, a pencil line for clarity, dots for engagement, dashes for delivery. Spelling and grammar run locally inside the extension with Harper: instant, free and offline.
- **Suggestion cards** when you click or select an underlined word: the fix and alternatives right under the word, a one-line reason, Dismiss, and Undo afterwards. Full keyboard flow: `Tab` into the card, `Enter` accepts, `Delete` dismisses, arrows move between suggestions, `Escape` returns to typing.
- **The buddy**, a procedural origami sticky note in the corner of a field whose face and folds react to your writing. Point at it for counts per kind; click it (or press `Alt+Shift+G` / `Option+Shift+G`) for the assistant panel:
  - *Review*: every suggestion with accept and dismiss on each row, filters by type, Fix all for unambiguous mistakes, a score header, and a collapsible *Done* history list with Undo or Restore.
  - *Rewrite*: improve, shorten, simplify, formal, friendlier, more confident, expand, fix mistakes only, or your own instruction, a one-step rewrite in your writing style, and collapsible *Page goals* (audience, formality, intent and domain, savable as defaults). In an empty field it drafts from a description.
  - *Insights*: a writing score, word counts, reading and speaking time, readability, and optional AI tone reading.
- **Selection toolbar**: select text to rewrite just that part; select a single word for contextual synonyms.
- **Writing styles**: built-in styles and your own (tone, formality, length, audience, goal, example, instructions), with a live prompt preview, JSON import/export, a default, and per-site defaults.
- **Settings & popup**: per-site switches, timed pauses (`1 hour`, `until tomorrow`, `until I resume`), English dialect, personal dictionary, buddy paper colour and motion level (`Lively`, `Calm`, `Still`, or hidden), and local false-positive reports.

Not included: plagiarism checks, citations, mobile browsers, and direct edits in Google Docs (Docs draws text on a canvas, so checks there are read-only in the assistant panel without underlines or in-place replacement).

Fields marked `spellcheck="false"`, `data-gramm="false"`, `data-enable-grammarly="false"`, or inside `[data-grammarfree="off"]` are skipped.

---

## Providers

| Provider | Needs |
| --- | --- |
| ChatGPT (recommended) | Continue with ChatGPT; uses your ChatGPT plan, no API key |
| Google Gemini (free key) | Free API key from aistudio.google.com/apikey, no card |
| Chrome built-in AI (Gemini Nano) | Recent desktop Chrome with the Prompt API; on-device |
| Ollama | `OLLAMA_ORIGINS="chrome-extension://*"` when starting Ollama |
| LM Studio | Local server on, CORS enabled |
| OpenAI / OpenRouter / Groq / any OpenAI-compatible | API key and base URL |
| Anthropic | API key |

Keys and ChatGPT sign-in tokens stay in `chrome.storage.local` (restricted to trusted extension contexts so web-page content scripts never read them directly) and are only sent to the configured endpoint.

---

## Develop

Requires Node.js 24 and pnpm 10 (or [mise](https://mise.jdx.dev)).

```sh
pnpm install
mise run check        # typecheck, tests, extension build, site build
pnpm build            # builds .output/chrome-mv3 (load unpacked in chrome://extensions)
pnpm zip              # builds .output/grammarfree-<version>-chrome.zip
pnpm site:dev         # builds and serves the website at http://127.0.0.1:4173
pnpm test:ext         # runs headless Chromium E2E test with the extension loaded on /try
```

Layout:
- `src/core`: prompts, parsing, check engine, Harper local checker, providers, ChatGPT OAuth, update checker
- `src/content`: field detection, site adapters, text/geometry model, sessions, in-page UI (`ui/`)
- `src/ui`: shared design tokens, controls, and the origami buddy engine (`buddy/`)
- `src/lab`: Buddy Lab workbench (test/dev and `/buddy-lab` only, excluded from production extension builds)
- `entrypoints`: background service worker, content script, options, popup, and welcome pages
- `site`: public website sources (staged into `.output/site` and deployed to `grammarfree.co`)
- `docs`: design notes, architecture decisions, and distribution guide

---

## Releasing

```sh
pnpm version patch -m "chore: release %s"   # or minor / major
git push --follow-tags
```

Pushing a `vX.Y.Z` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml), which verifies the tag is on `main`, runs typecheck and tests, builds `grammarfree-<version>-chrome.zip`, attaches it to a GitHub Release, and submits to the Chrome Web Store when store credentials are configured. See [docs/distribution.md](docs/distribution.md).

## License

[MIT](LICENSE)
