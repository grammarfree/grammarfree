# 🤝 Contributing to grammarfree

Thank you for your interest in contributing to **grammarfree**!

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

## 🚀 Getting started

This repo uses [mise](https://mise.jdx.dev) for Node and pnpm versions.

```sh
git clone https://github.com/grammarfree/grammarfree.git
cd grammarfree
mise install
pnpm install
```

`pnpm install` runs `wxt prepare` automatically so TypeScript types for Chrome/WXT are ready right away.

## Running checks

Before opening or updating a pull request, run the full local verification suite:

```sh
mise run check
```

This runs both TypeScript checks, the Vitest suites, the Chrome extension build, and the website build.

If your change touches the content script, underlines, cards, assistant panel, or rewrite logic, also run the real-browser extension E2E test:

```sh
pnpm test:ext
```

If your change touches the paper buddy (`src/ui/buddy/` or `src/ui/Buddy.tsx`), also verify its contracts and visuals:

```sh
pnpm buddy:measure
pnpm buddy:sweep --label before
# make your changes
pnpm buddy:sweep --label after
pnpm buddy:sweep --compare before after
```

## Testing the extension manually in Chrome

1. Run `pnpm build`.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Select `.output/chrome-mv3`.
4. Run `pnpm site:dev` and test on `http://127.0.0.1:4173/try` and `http://127.0.0.1:4173/notes`.
5. After rebuilding, click the reload icon on grammarfree's card in `chrome://extensions` and reload your test tab.

## Pull request & commit guidelines

- **Conventional Commits**: PR titles and commits follow `type(scope): summary` (for example, `fix(content): preserve selection after undo` or `docs(site): clarify Ollama CORS setup`), with the subject line at or under 72 characters.
- **Keep scopes focused**: One logical change per PR. Include tests for bug fixes and new behaviour.
- **Product naming**: Always write `grammarfree` in lowercase.
- **Privacy first**: Never add analytics, telemetry, remote code loading, or external font/script requests to the extension or website. Never commit API keys, tokens, or personal data.

## Reporting bugs or requesting features

- Use the [issue templates](https://github.com/grammarfree/grammarfree/issues/new/choose).
- Reproduce bugs using the sample fields on [grammarfree.co/try](https://grammarfree.co/try) whenever possible, and strip any API keys or private writing before sharing screenshots or logs.
- For security vulnerabilities, please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
