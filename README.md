<div align="center">

<img src="assets/avatar-512.png" alt="grammarfree" width="96" height="96">

# grammarfree

**Clear writing. Still your voice.**

A Chrome extension that checks spelling, grammar, clarity, engagement, and tone in any text box — locally with [Harper](https://writewithharper.com) on your device, and optionally with the AI provider you choose. No grammarfree account and no grammarfree server.

[![CI](https://github.com/grammarfree/grammarfree/actions/workflows/ci.yml/badge.svg)](https://github.com/grammarfree/grammarfree/actions/workflows/ci.yml)
[![Extension E2E](https://github.com/grammarfree/grammarfree/actions/workflows/ext-e2e.yml/badge.svg)](https://github.com/grammarfree/grammarfree/actions/workflows/ext-e2e.yml)
[![Latest Release](https://img.shields.io/github/v/release/grammarfree/grammarfree?label=release&color=2b2a22)](https://github.com/grammarfree/grammarfree/releases/latest)
[![License: MIT](https://img.shields.io/github/license/grammarfree/grammarfree?color=2b2a22)](LICENSE)
[![Website](https://img.shields.io/badge/website-grammarfree.co-ffe15a?labelColor=2b2a22)](https://grammarfree.co)

[Website](https://grammarfree.co) · [Get started](https://grammarfree.co/start) · [Documentation](https://grammarfree.co/docs/) · [Try it](https://grammarfree.co/try) · [Notes](https://grammarfree.co/notes) · [Releases](https://github.com/grammarfree/grammarfree/releases)

</div>

---

<p align="center">
  <img src="docs/images/suggestion-card.png" alt="Inline suggestion card showing diff preview, Accept and Dismiss actions, and the sticky-note buddy" width="820">
</p>

## What it does

- **On-device checks out of the box** — [Harper](https://writewithharper.com) checks spelling, grammar, and basic style directly inside the extension with no API key and no network calls.
- **Bring your own AI** — Connect your ChatGPT account (no API key needed), a free Google Gemini key, Chrome built-in AI (Gemini Nano), local Ollama / LM Studio, Anthropic, or any OpenAI-compatible API. Requests go straight from your browser to your provider.
- **Four distinct suggestion kinds** — Correctness (red squiggle), Clarity (blue line), Engagement (green dots), and Delivery (purple dashes), identifiable by both colour and stroke.
- **Three-tab assistant panel (`Alt+Shift+G` / `Option+Shift+G`)**:
  - **Review** — All suggestions grouped by kind, **Fix all**, writing score, and a collapsible **Done** history with Undo and Restore.
  - **Rewrite** — Whole-field rewrites, drafting from scratch, custom writing styles, and collapsible **Page goals** (audience, formality, domain, intent).
  - **Insights** — Local word/sentence counts, reading & speaking time, readability, and on-demand AI tone reading.
- **Inline selection toolbar** — Highlight a single word for contextual synonyms, or highlight a sentence to rewrite just that passage.
- **The sticky-note buddy** — A small paper companion in the corner of your active field that reflects writing state through expression and origami folds, stays out of your way, and supports Lively, Calm, or Still motion.

<details>
<summary>More screenshots (Assistant panel &amp; Settings)</summary>

<p align="center">
  <img src="docs/images/assistant-panel.png" alt="grammarfree assistant panel showing Review tab, score summary, and suggestions" width="820">
</p>
<p align="center">
  <img src="docs/images/settings.png" alt="grammarfree Settings page showing AI provider connection and preferences" width="820">
</p>

</details>

## Install

### Chrome Web Store

grammarfree is currently in review on the Chrome Web Store. Once approved, Chrome will install and update it automatically.

### Install from GitHub Releases (available now)

1. Download the latest `grammarfree-*-chrome.zip` from [**GitHub Releases**](https://github.com/grammarfree/grammarfree/releases/latest) and unzip it to a folder you keep.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

**Updates:** Manual GitHub Release installs check GitHub's public `releases/latest` endpoint at most once a day (sending no writing, settings, or identifier) and show a quiet notice in the toolbar menu and Settings when a newer release ships. Chrome Web Store installs never make this request.

## Supported AI providers

| Provider | What you need | Where your text goes |
| :--- | :--- | :--- |
| **None (Harper only)** | Nothing | Stays on your device |
| **ChatGPT** *(recommended)* | ChatGPT account (`Continue with ChatGPT`, no API key) | OpenAI |
| **Google Gemini** | API key from Google AI Studio | Google |
| **Chrome built-in AI** | Recent desktop Chrome with Gemini Nano | Stays on your device |
| **Ollama / LM Studio** | Local server running on your computer | Stays on your device |
| **OpenAI-compatible** | Base URL + API key (OpenAI, OpenRouter, Groq, Together, …) | That service |
| **Anthropic** | Anthropic API key | Anthropic |

## Privacy & security

- **No grammarfree account, no relay server, no analytics, no telemetry.**
- Settings, API keys, ChatGPT tokens, dictionary, writing styles, and local reports live in Chrome's local extension storage (`TRUSTED_CONTEXTS` only — web pages and content scripts cannot read stored credentials directly) and are never synced.
- Password, email, number, read-only, disabled, and opted-out fields (`data-grammarfree="off"`, `spellcheck="false"`, `data-gramm="false"`) are always skipped.
- Full details: [Privacy policy](https://grammarfree.co/privacy) · [Data-flow guide](https://grammarfree.co/docs/privacy) · [Security policy](SECURITY.md)

## Repository structure

This repository contains both the **Chrome extension** and the **public website** (`https://grammarfree.co`) in one workspace so they share a single source of truth for design tokens (`src/ui/tokens.css`), fonts (`public/fonts/`), the buddy engine (`src/ui/buddy/`), and end-to-end extension tests against `/try`:

| Path | Role |
| :--- | :--- |
| `entrypoints/` | Extension service worker (`background.ts`), content script, popup, options, and welcome pages |
| `src/core/` | Check engine, Harper integration, AI providers, settings, styles, and release update checker |
| `src/content/` | In-page underlines, cards, selection toolbar, assistant panel, and buddy placement |
| `src/ui/` | Shared design tokens and the paper buddy + toolbar icon engine |
| `src/pages/` | Shared UI for popup, options, and welcome pages |
| `site/` | Public website sources staged to `.output/site` (`grammarfree.co`) |
| `src/lab/` | Dev-only Buddy Lab for visual testing (excluded from production `grammarfree.co` deploys) |
| `tests/` | Vitest unit, contract, and staged-site suites |
| `scripts/` | Site staging, extension E2E runner, icon generation, and buddy measurement tools |

## Develop

Requires [mise](https://mise.jdx.dev) (Node 24 + pnpm 10).

```sh
mise install
pnpm install
```

| Command | Purpose |
| :--- | :--- |
| `pnpm build` | Build the Chrome extension into `.output/chrome-mv3` |
| `pnpm dev` | Run WXT in watch mode |
| `pnpm site:dev` | Build and serve the local site at `http://127.0.0.1:4173` (includes dev Buddy Lab) |
| `pnpm build:site:prod` | Build the clean production site (excludes Buddy Lab) |
| `pnpm test` | Run Vitest unit and buddy contract suites |
| `pnpm test:ext` | Run headless Chromium end-to-end test against `/try` |
| `mise run check` | Full verification: type checks, tests, extension build, and site build |
| `pnpm zip` | Package a release zip into `.output/grammarfree-<version>-chrome.zip` |

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, commit conventions, and buddy verification tools.

## License

[MIT](LICENSE)
