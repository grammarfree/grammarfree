# Provider logos

One SVG per `ProviderKind`, drawn by the extension (`src/ui/ProviderIcons.tsx`) and the website (`<!--gf:logo name-->`, filled in by `scripts/stage-site.mjs`). `__ID__` in a file is replaced with a per-copy id so gradient references stay unique on a page. Monochrome logos use `currentColor`, so they follow the theme's ink.

| File | Source |
| --- | --- |
| `chatgpt.svg`, `anthropic.svg`, `gemini.svg`, `ollama.svg`, `lmstudio.svg` | [@lobehub/icons-static-svg](https://github.com/lobehub/lobe-icons) 1.107.0 (`openai`, `claude-color`, `gemini-color`, `ollama`, `lmstudio`), MIT |
| `chrome-ai.svg` | Drawn here from the Chrome mark's geometry, in Google's colours |
| `openai-compatible.svg` | Lucide `plug`, ISC |

The logos are their owners' trademarks. They are shown only to name the service each setting connects to.
