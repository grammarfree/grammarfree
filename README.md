<div align="center">

<img src="assets/avatar-512.png" alt="grammarfree" width="96" height="96">

# ✍️ grammarfree

**Clear writing. Still your voice.**

A friendly, privacy-first Chrome extension that checks spelling, grammar, clarity, engagement, and tone in any text box — offline on your device with [Harper](https://writewithharper.com), plus optional AI from the provider *you* choose. No grammarfree account and no grammarfree server.

[![CI](https://github.com/grammarfree/grammarfree/actions/workflows/ci.yml/badge.svg)](https://github.com/grammarfree/grammarfree/actions/workflows/ci.yml)
[![Extension E2E](https://github.com/grammarfree/grammarfree/actions/workflows/ext-e2e.yml/badge.svg)](https://github.com/grammarfree/grammarfree/actions/workflows/ext-e2e.yml)
[![Latest beta](https://img.shields.io/github/v/release/grammarfree/grammarfree?include_prereleases&sort=semver&filter=v*&label=beta&color=2b2a22)](https://github.com/grammarfree/grammarfree/releases)
[![License: MIT](https://img.shields.io/github/license/grammarfree/grammarfree?color=2b2a22)](LICENSE)
[![Website](https://img.shields.io/badge/website-grammarfree.co-ffe15a?labelColor=2b2a22)](https://grammarfree.co)

🌐 [Website](https://grammarfree.co) · 🚀 [Get started](https://grammarfree.co/start) · 📖 [Docs](https://grammarfree.co/docs/) · 🧪 [Try online](https://grammarfree.co/try) · 📝 [Notes](https://grammarfree.co/notes) · 📦 [Releases](https://github.com/grammarfree/grammarfree/releases)

</div>

---

<p align="center">
  <img src="docs/images/suggestion-card.png" alt="Inline suggestion card showing diff preview, Accept and Dismiss actions, and the sticky-note buddy" width="820">
</p>

## ✨ Highlights

- ⚡ **Instant offline checks** — [Harper](https://writewithharper.com) checks spelling, grammar, and punctuation right inside Chrome with zero network requests.
- 🧠 **Bring your own AI** — Sign in with your ChatGPT account (no API key), paste a free Google Gemini key, use Chrome built-in AI (Gemini Nano), or connect Claude, Ollama, LM Studio, or any OpenAI-compatible API.
- 🎨 **Four distinct suggestion kinds** — Correctness (red squiggle), Clarity (blue line), Engagement (green dots), and Delivery (purple dashes) — distinguishable by colour *and* stroke.
- 🗂️ **3-tab assistant panel (`Alt+Shift+G` / `Option+Shift+G`)**
  - **Review** — Grouped suggestions, one-click **Fix all**, writing score, and a collapsible **Done** history with Undo & Restore.
  - **Rewrite** — Tone & length rewrites, drafting from scratch, custom writing styles, and collapsible **Page goals**.
  - **Insights** — Local word/sentence counts, reading time, readability, and on-demand AI tone reading.
- 🐥 **The origami paper buddy** — Lives quietly in your text box corner, reflects writing state through expressions and folds, stays clear of text and password managers, and supports Lively, Calm, or Still motion.
- 🎛️ **Real control over how you write** — Suggestion strength (*Light touch*, *Balanced*, *Thorough*), pause timing, Fact check & generic-phrasing helpers, automatic suppression of Chrome's duplicate red spellcheck underlines, and smart skipping of password/name/address/autofill fields.

<details>
<summary>📸 More screenshots — Assistant panel &amp; Settings</summary>

<p align="center">
  <img src="docs/images/assistant-panel.png" alt="grammarfree assistant panel showing Review tab, score summary, and suggestions" width="820">
</p>
<p align="center">
  <img src="docs/images/settings.png" alt="grammarfree Settings page showing visual AI provider picker and preferences" width="820">
</p>

</details>

## 🚀 Install

### Chrome Web Store

grammarfree is currently in Chrome Web Store review. Once approved, Chrome will install and update it automatically.

### 📦 Install from GitHub Releases (available now)

1. Download [**the latest beta**](https://github.com/grammarfree/grammarfree/releases/download/beta/grammarfree-beta-chrome.zip) and unzip it to a folder you keep. Every beta is numbered (`0.1.0-beta.3`) and listed on [GitHub Releases](https://github.com/grammarfree/grammarfree/releases).
2. Open `chrome://extensions` in Chrome and toggle **Developer mode** on.
3. Click **Load unpacked** and pick the unzipped folder.

🔔 **Automatic update notices:** Manual GitHub Release installs check GitHub's public releases API at most once a day (sending no writing, settings, or identifier) and show a quiet banner in the popup and Settings when a newer release ships. A beta hears about newer betas and stable releases; a stable install only about stable releases. Chrome Web Store installs never make this request.

## 🤖 Supported AI providers

| Provider | Setup | Where your text goes |
| :--- | :--- | :--- |
| **Offline only (Harper)** | Built in — nothing to set up | Stays on your device |
| **ChatGPT** *(easiest)* | Sign in with your ChatGPT account (no API key) | OpenAI |
| **Google Gemini** | Free API key from Google AI Studio | Google |
| **Chrome built-in AI** | Recent desktop Chrome with Gemini Nano | Stays on your device |
| **Claude (Anthropic)** | Anthropic API key | Anthropic |
| **Ollama / LM Studio** | Local server on your computer | Stays on your device |
| **OpenAI-compatible** | Base URL + API key (OpenAI, OpenRouter, Groq, Together…) | That service |

## 🔒 Privacy & security

- **No grammarfree account, no relay server, no analytics, no ads.**
- Credentials and settings live in Chrome's `TRUSTED_CONTEXTS`-only local storage (content scripts and web pages can never read keys directly) and are never synced.
- Password, email, phone, name, address, payment, search, and password-manager autofill fields (1Password, Bitwarden, LastPass, Dashlane) are automatically skipped.
- 📄 [Privacy policy](https://grammarfree.co/privacy) · [Data-flow guide](https://grammarfree.co/docs/privacy) · [Security policy](SECURITY.md)

## 🗺️ Repository layout

The **Chrome extension** and the **public website** (`https://grammarfree.co`) live together in one workspace so they share a single source of truth for design tokens (`src/ui/tokens.css`), fonts (`public/fonts/`), the buddy engine (`src/ui/buddy/`), and real-browser E2E tests against `/try`:

| Folder | What's inside |
| :--- | :--- |
| `entrypoints/` | Service worker (`background.ts`), content script, popup, options, and welcome pages |
| `src/core/` | Check engine, Harper integration, AI providers, settings, writing styles, and update checker |
| `src/content/` | Underlines, diff cards, selection toolbar, assistant panel, and smart buddy placement |
| `src/ui/` | Shared design tokens, custom `<Select>`, provider icons, and the paper buddy engine |
| `src/pages/` | Shared components for popup, options, and welcome pages |
| `site/` | Public website sources staged to `.output/site` (`grammarfree.co`) |
| `src/lab/` | Dev-only Buddy Lab for visual verification (automatically excluded from production `grammarfree.co`) |
| `tests/` | Vitest unit, buddy contract, and staged-site suites |
| `scripts/` | Site staging, extension E2E runner, icon generation, and buddy measurement tools |

## 🛠️ Develop

Requires [mise](https://mise.jdx.dev) (Node 24 + pnpm 10).

```sh
mise install
pnpm install
```

| Command | What it does |
| :--- | :--- |
| `pnpm build` | Build the Chrome extension into `.output/chrome-mv3` |
| `pnpm dev` | Run WXT in watch mode |
| `pnpm site:dev` | Build and serve the local site at `http://127.0.0.1:4173` (includes dev Buddy Lab) |
| `pnpm build:site:prod` | Build the clean production site (excludes Buddy Lab) |
| `pnpm test` | Run all Vitest unit & buddy contract suites |
| `pnpm test:ext` | Run headless Chromium end-to-end test against `/try` |
| `mise run check` | Full check: type checks, tests, extension build, and site build |
| `pnpm zip` | Package `.output/grammarfree-<version>-chrome.zip` |

## 🤝 Contributing

Pull requests, bug reports, and ideas are warmly welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md) to get started.

We love readable, [Conventional Commits](https://www.conventionalcommits.org/) history — feel free to use [gitmoji](https://gitmoji.dev/) in PR descriptions and release notes! 🎉

## 📄 License

[MIT](LICENSE)
