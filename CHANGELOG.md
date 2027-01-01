# Changelog

All notable changes to **grammarfree** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Nothing is released yet. Betas are numbered `X.Y.Z-beta.N` and each one is a [GitHub pre-release](https://github.com/grammarfree/grammarfree/releases) with its own notes. When a version leaves beta, its notes move from Unreleased into a numbered section here.

## [Unreleased]

### Added

- **On-device grammar & spelling checks** powered by [Harper](https://writewithharper.com) (`harper.js`), working offline with no API key required.
- **Bring-your-own-AI checks, rewrites, synonyms, drafting, and tone reading** supporting ChatGPT (`Continue with ChatGPT` OAuth), Google Gemini, Chrome built-in AI (Gemini Nano), Ollama, LM Studio, Anthropic, and OpenAI-compatible endpoints.
- **In-page underlines & cards** for four suggestion kinds (Correctness, Clarity, Engagement, Delivery), with diff previews, keyboard navigation (`Alt+Shift+K`), Undo toasts, dictionary additions, and local-only issue reporting.
- **Three-tab assistant panel (`Alt+Shift+G` / `Option+Shift+G`)**: Review with Fix all and Done history, Rewrite with styles and page goals, and Insights with local statistics and AI tone analysis.
- **Paper buddy companion** with seven paper colours, three motion levels (Lively, Calm, Still), expressive origami folds, and hover summary pill.
- **Privacy & security defaults**: `TRUSTED_CONTEXTS`-only credential storage, hostname-only badge state, automatic skipping of sensitive fields, and one-click local data erasure.
- **Public documentation website & local Notes studio** at [grammarfree.co](https://grammarfree.co).
- **Automatic multi-provider failover**: Configure ordered backup AI providers in Settings so rate limits or outages automatically fall back to your next ready provider without interrupting your writing.
- **Clearer AI provider cards**: Live **Active**, **Backup #1**, and **Ready** status badges make it obvious which provider is primary and which backups are configured.
- **Right-click check on demand**: Right-click any text field and choose **Check with grammarfree** to check it immediately, even in fields skipped by default.
- **Compact & minimal suggestion popups**: New **Suggestion popup detail** setting (*Minimal*, *Compact*, or *Detailed*) plus an inline expand chevron (`▾`) so you see just the fix until you want the full explanation.
- **Stats & learning dashboard**: Tracks checks, accepted fixes, acceptance rate, active streak, and category breakdowns locally in Chrome — and suggests personal dictionary words and preference tweaks based on what you dismiss.
- **Stepped Writing Style slider & 7-day mini bar chart in toolbar popup**: Cleaner popup with a tactile style slider and an at-a-glance 7-day bar chart linking straight to Stats.
- **Visual AI provider cards & richer writing preferences**: Brand-icon provider cards (ChatGPT, Gemini, Claude, Chrome AI, Ollama, LM Studio, OpenAI-compatible), custom dropdowns, strictness levels, pause-delay timing, and writing helper toggles.
- **Dismissals are remembered, and rules can be turned off**: a dismissed suggestion stays dismissed for the same sentence on the same site after a reload (kept only as salted fingerprints on your device), and a suggestion card's menu can turn off its rule, with a list in Settings to turn it back on.

### Improved

- **Website**: The whole site is now made of the buddy's paper. On the home page you fix eleven mistakes while the buddy's face keeps score, and `/start` is a four-step list you can tick off. Notes, the samples on Try it, the privacy policy, the changelog and the docs each have a sheet of their own, and the docs menu opens from a bar on a phone. To go back to the old site, revert the pull request that added this line.
- **Fix all does more, and undoes in one step**: Misspellings with several candidates now count when the first is clearly the word meant, and one undo takes the whole Fix all back, across formatting and paragraphs too, as long as you press it before typing or changing anything else on the page. After that, and in editors with their own undo, it can take a press for each stretch of text. A word the on-device checker doesn't know that starts with a capital may be a name, so it only counts when two neighbouring letters were swapped: "Teh" is fixed, "Definately" is left for you. AI corrections see the whole sentence and aren't held to that.
- **Smarter non-prose field filtering**: Automatically skips search, find, filter, query, command-palette, username/login, autofill, PII, and tiny short-code inputs.
- **Cleaner focus & unfocus behavior**: Clicking away from a field or switching tabs immediately closes open cards/toolbars and hides the corner buddy.
- **No duplicate browser spellcheck lines**: Suppresses Chrome's built-in dotted red underline while grammarfree is active in a field, and keeps the buddy clear of card borders and password manager icons.
- **Settings changes stick**: a change made in Settings or the popup is kept even if you close it straight away, and erasing all data no longer brings some of it back when a change was still being saved.

### Fixed

- **OpenAI connections work with the default model again**: requests using `gpt-5-mini` failed after OpenAI shut it down. New and saved OpenAI setups using the default now use `gpt-6-luna`. To roll this back, revert the pull request that added this line.
- **Nothing from incognito in your stats**: checks, fixes and dismissed words in incognito windows are no longer recorded, and the privacy page now says which counts and words are kept, and how to clear them.
- **Accept reaches Slate editors**: a fix in a Slate editor used to change the page only, and the next keystroke put the misspelling back. Slate's own text now changes, and Fix all and undo work there too.
- **Fixes stick in CKEditor**: accepting a suggestion in a CKEditor 5 field used to change nothing; it now applies, and undo takes it back.
- **Cancelled AI requests stop in Chrome 161 and later**: changing the text or closing the page left the request open, and the provider kept working on it.
- **Other languages are left alone**: a paragraph that isn't in English is no longer underlined almost word for word. Chrome's own spellcheck comes back for it, and the AI check reads it by its own language's rules.
- **Settings read better and fit a phone**: links, badges and chart dates have enough contrast, nothing scrolls sideways, and a provider that still needs a key no longer says Active.
- **New words are still learned when the list is full**: once 120 dismissed words were stored, a newly dismissed one was dropped at once. It now stays, and the least-dismissed older word makes room.
- **Stats fits a phone**: a long dismissed word no longer makes the Settings page scroll sideways.
- **Right-click check works in search boxes**: it used to report a blank page.
- **Tab stays yours while you type**: a card that opens by itself no longer catches Tab. Press `Alt+Shift+K` to move into it; Tab still moves into a card you clicked open.
- **Editors in frames that load small**: grammarfree now starts once the frame has grown, instead of never.
- **Half-finished Gemini and Ollama replies are refused**: a reply that was cut off or blocked now shows an error, instead of a rewrite with its end missing.
- **Changes made from a card stick**: a word added to your dictionary, a dismissal or a setting changed on a web page is no longer lost if you close the page straight away.
- **Erasing all data ends an open ChatGPT sign-in**: finishing one after erasing used to store the account again. An API key you were testing no longer comes back either. The confirmation now names your ChatGPT sign-in, stats and dismissed words too.
- **An erase holds in other open tabs**: after Erase all grammarfree data, an Undo, a typed key or an unfinished ChatGPT sign-in from before it is no longer saved, and the sites of open tabs are forgotten. A connection test or model list whose setup was erased or changed in another window is refused instead of sent. A request already on its way when you erase can't be called back. Erasing now asks OpenAI to end a ChatGPT sign-in, as signing out does; that can fail, and the privacy page says where to check.
- **Two Settings tabs no longer undo each other**: switching provider, testing the connection or editing backups keeps what was saved in another tab, and a style past the limit is refused with a message instead of vanishing.
- **Copies of styles with long names stay**: duplicating one used to make a name over the limit, and the copy was gone the next time you opened Settings.
- **Going back to an older version keeps your backups**: a backup provider the older build doesn't know is no longer dropped.
- **A page left open during an update says when something wasn't saved**: adding a word, dismissing a suggestion or changing a setting there used to look saved and was lost. It now says so, and to reload the page.

[Unreleased]: https://github.com/grammarfree/grammarfree/commits/main
