# Changelog

All notable changes to **grammarfree** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-01

Initial public release of grammarfree.

### Added

- **On-device grammar & spelling checks** powered by [Harper](https://writewithharper.com) (`harper.js`), working offline with no API key required.
- **Bring-your-own-AI checks, rewrites, synonyms, drafting, and tone reading** supporting ChatGPT (`Continue with ChatGPT` OAuth), Google Gemini, Chrome built-in AI (Gemini Nano), Ollama, LM Studio, Anthropic, and OpenAI-compatible endpoints.
- **In-page underlines & cards** for four suggestion kinds (Correctness, Clarity, Engagement, Delivery), with diff previews, keyboard navigation (`Alt+Shift+K`), Undo toasts, dictionary additions, and local-only issue reporting.
- **Three-tab assistant panel (`Alt+Shift+G` / `Option+Shift+G`)**:
  - **Review** tab with grouped suggestions, Fix all, writing score, and collapsible Done history (Undo / Restore).
  - **Rewrite** tab with quick rewrite modes, custom instructions, drafting, custom writing styles (with JSON import/export), and collapsible Page goals.
  - **Insights** tab with local writing statistics and on-demand AI tone analysis.
- **Paper buddy companion** with seven paper colours, three motion levels (Lively, Calm, Still / reduced-motion aware), expressive origami folds, and hover summary pill.
- **Security & privacy defaults**: `TRUSTED_CONTEXTS`-only storage for credentials, hostname-only session badge state, automatic skipping of password/email/number/opted-out fields, and one-click local data erasure.
- **Quiet update notifications** for manual GitHub Release installs (automatically skipped on Chrome Web Store installs).
- **Public documentation website & local Notes scratchpad** at [grammarfree.co](https://grammarfree.co).

[0.1.0]: https://github.com/grammarfree/grammarfree/releases/tag/v0.1.0
