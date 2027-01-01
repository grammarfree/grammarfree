# Chrome Web Store listing

Copy for each field in the developer dashboard. Paste the text inside the code blocks. The store shows plain text, so the blocks use no markdown.

## Before you paste

- The name and the 132-character summary come from the manifest in `wxt.config.ts`, not from the dashboard. Name: `grammarfree`. Summary, 85 characters: `Grammar, clarity and tone suggestions from the AI you choose. No account, no server.`
- Google's guidance for test versions asks for a beta label at the end of the name and a beta notice in the description. The description below has the notice. To label the name, change `name` in `wxt.config.ts` to `grammarfree beta` before the first upload, and change it back for the public release.
- Keep provider and product names out of the description. The store rejected 0.1.0 for keyword stuffing (Yellow Argon) over a list of AI providers. Name a provider only where the privacy text needs it (ChatGPT sign-in and the Gemini free tier). The full list lives in the extension's settings (Connection, Supported providers), at https://grammarfree.co/docs/providers and in the README; link to the docs page instead of listing names here or in the manifest summary.
- Visibility is not part of the listing. Set it to Private in the Distribution tab (see [docs/distribution.md](../docs/distribution.md)).

## Store listing tab

### Detailed description

```text
This extension is for beta testing. Features and wording may change between versions.

grammarfree checks what you write in web page text fields and suggests fixes. Spelling and grammar are checked on your own computer. Clarity, engagement and tone suggestions come from an AI provider you choose and connect yourself. You don't create an account, and your writing never passes through a server of ours.

What it does
- Underlines suggestions as you type in text areas, text inputs and rich editors. Each kind has its own colour and line: a squiggle for mistakes, a pencil line for clarity, dots for engagement, dashes for delivery.
- Click or select an underlined word to see its fix right under the word: accept it, pick an alternative, or dismiss it. Accepted fixes undo with Ctrl+Z (⌘Z on Mac), like your own typing.
- A small sticky note in the corner of the field shows how your writing is going. Click it, or press Alt+Shift+G, to open the assistant. Review lists every suggestion with accept and dismiss on each row, fixes unambiguous mistakes in one step, and keeps recent page changes in a collapsible Done list with Undo. Rewrite improves, shortens, simplifies or changes the tone of your text, holds per-page writing goals, or follows your own instruction, and in an empty field it writes a first draft from a description. Insights shows a writing score, reading time, readability and the tone your text gives off.
- Rewrites just the part you select. Select one word to see synonyms that fit the sentence.
- Lets you set audience, formality and intent for each page, choose your English dialect, keep a personal dictionary, and turn checking off per site from the toolbar popup.

Your AI, your choice
Works with the AI provider you choose: cloud providers with your own API key or account sign-in, or local models that run on your own computer. The supported providers are listed in the extension's settings and at https://grammarfree.co/docs/providers. Spelling and grammar checks keep working with no AI connected.

Privacy
- Spelling and grammar checks run inside the extension. Your text does not leave your computer for them.
- For AI suggestions, the extension sends the text of the field you are editing, after you pause typing, to the provider you chose. If you add backup providers and that request fails, the same text goes to your backups in turn. It goes to no one else. With a model that runs on your own computer and no online backup, it stays there.
- Your settings, dictionary, API keys, ChatGPT sign-in tokens, ChatGPT account email, daily counts of checks and fixes, single words you dismissed and one-way fingerprints of dismissed suggestions stay in this browser's trusted extension storage (never readable by page content scripts). They are not synced or uploaded.
- No analytics, no tracking, no ads.
- Password fields, read-only and disabled fields, and fields marked spellcheck="false" are never checked.
- With Continue with ChatGPT, the text goes from the browser to OpenAI on the user's ChatGPT account and plan. grammarfree gets no access to their chats, and the sign-in tokens and account email are kept in the browser. Signing out deletes them there and revokes the sign-in with OpenAI.
- Google may use text sent through the free Gemini tier to improve its products. For private writing, use a paid key or a local model.

Limits
Google Docs draws text on a canvas, so checks there are read-only in the assistant panel without underlines or automatic replacement. Mobile browsers are not supported. There is no plagiarism checker.

Questions or problems: support@grammarfree.co or https://grammarfree.co/docs/troubleshooting
```

### Category and language

- Category: Productivity, or the closest writing or tools category the dashboard offers.
- Language: English.

### Graphic assets

| Asset | Size | Status |
| --- | --- | --- |
| Store icon | 128x128 | Required. Upload `public/icon-128.png` (written by `pnpm icons`). |
| Screenshots | 1280x800, one to five | At least one required. |
| Small promo tile | 440x280, PNG or JPEG | Optional. |
| Marquee promo tile | 1400x560, PNG or JPEG | Optional. |
| Video | YouTube link | Optional. |

Suggested screenshots, in order: underlines and a suggestion card in a text area; the assistant panel on Review; Rewrite with options; Insights; the settings page with the provider choice. Capture them from a real build on a plain page, not from a mock-up.

### Additional fields

- Homepage URL: `https://grammarfree.co`
- Support URL: `https://grammarfree.co/docs/troubleshooting`
- Support email: `support@grammarfree.co`
- Mature content: leave off.

## Privacy practices tab

### Single purpose

```text
Check the text a person is writing in web page text fields for spelling, grammar, clarity and tone, and offer suggestions they can accept.
```

### Permission justifications

Paste each into the matching field. The dashboard lists permissions from the manifest, so field names follow the manifest.

`storage`

```text
Saves the user's settings, writing styles, personal dictionary, per-site off switches and pauses, AI provider API keys, ChatGPT sign-in tokens and account email, a list of suggestions the user reported as wrong, daily counts of checks and of accepted and dismissed suggestions, single words the user dismissed, and one-way fingerprints of dismissed suggestions so they stay dismissed, in the browser's local extension storage. Nothing is synced or uploaded.
```

`activeTab`

```text
When the user opens the toolbar popup, the extension reads the address of the tab they are looking at, so it can show and change that site's on or off switch. It is used only after that click and only for that tab.
```

`contextMenus`

```text
Adds one item, "Check with grammarfree", to the right-click menu in editable text fields. Choosing it checks that field straight away. The item appears only in text fields and reads nothing until the user chooses it.
```

`alarms`

```text
When the user pauses grammarfree for an hour or until tomorrow, an alarm wakes the extension at that time so the toolbar button shows it is on again. Another alarm is set while the declarativeNetRequest rule below is in place: if Chrome stops the extension's worker during an AI request, it wakes the extension to remove the rule. No data is involved.
```

`declarativeNetRequestWithHostAccess`

```text
Lets a cancelled AI request really stop. When the user edits text that is being checked, the extension cancels the request, but Chrome 161 and later can leave such a request open unless the extension has a header rule. The extension adds one temporary rule when an AI request starts and removes it afterwards. If Chrome stops the extension's worker first, an alarm wakes it to remove the rule, normally within 30 seconds; Chrome also drops the rule when it restarts. The rule is limited to the extension's own requests and removes a header it never sends. It blocks, redirects and changes nothing, and does not apply to web pages.
```

Host permissions `http://localhost/*`, `http://127.0.0.1/*`, `https://auth.openai.com/*` and `https://api.openai.com/*`

```text
localhost and 127.0.0.1 let the extension send requests to AI models the user runs on their own computer, such as a local model server; those requests never leave the user's machine. They also let the extension see OpenAI's sign-in redirect to http://127.0.0.1 in the sign-in tab it opened, so it can finish Sign in with ChatGPT. Nothing listens on that address and nothing is sent to it. auth.openai.com and api.openai.com are used only when the user chooses Continue with ChatGPT: the first to sign in and refresh the sign-in, the second to send the text they are checking to OpenAI on their own ChatGPT plan.
```

Content script on `https://*/*` and `http://*/*` (the install warning about reading data on all websites)

```text
The extension has to run on the pages where people write. Its content script finds the text field the user is editing, draws underlines under mistakes, shows suggestion cards, and replaces text when the user accepts a suggestion. It acts only on the focused field and never reads other page content. It skips password, read-only and disabled fields, and does nothing on sites the user has turned off. It runs on every http and https page, including frames, because people write on any site. It reads the field that has focus as the user types, and sends text to the user's AI provider only after they pause. If that request fails, it sends the same text to any backup providers the user added.
```

Optional host permissions `https://*/*` and `http://*/*`

```text
The user chooses their own AI provider in settings, either a cloud service or a server of their own. Chrome asks the user to allow that one provider address when they connect it. The extension cannot reach any other address until the user allows it.
```

If a reviewer asks about the other manifest entries:

- `web_accessible_resources` (`fonts/*.woff2`): the bundled Atkinson Hyperlegible Next font files, so the suggestion cards drawn inside pages use the extension's typeface. No script or data is exposed.
- `content_security_policy` with `wasm-unsafe-eval`: lets the background worker run Harper, the grammar checker, which ships inside the package as a WebAssembly file. Nothing is downloaded or evaluated from the network.

### Remote code

Answer: No, I am not using remote code. All code, including the WebAssembly grammar checker, ships in the package.

### Data use

Tick the types of data the extension handles:

- Personally identifiable information: the email on the user's ChatGPT account (with Continue with ChatGPT), stored on the device. The sign-in's ID token, stored with it, can also carry a name.
- Authentication information: provider API keys and ChatGPT sign-in tokens, stored on the device. Each is sent only to its own provider.
- Website content: the text of the field being edited, sent to the AI provider the user chose and, if that request fails, to the backup providers the user added. Stored on the device only: suggestions the user reported as wrong, with their sentence and the site's host name; single words the user dismissed; and one-way fingerprints of dismissed suggestions.

Google's [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) counts an email address as personally identifiable information, and asks for disclosure even when data stays on the device.

Leave the other types unticked. If the form's definitions read differently from this list when you open it, follow the form's definitions.

Tick all three certifications. Each is true: grammarfree sells no data, uses the text only to produce the suggestion the user asked for, and has no lending use.

### Privacy policy

The policy is `site/privacy.html`, the one source for it. Enter `https://grammarfree.co/privacy` in the Privacy policy field. Keep it in step with the extension: the policy must change in the same release as any change to what is read, sent or stored, and the data-use answers above must match it.

### Notes for the reviewer

If the dashboard shows a test instructions field, use this:

```text
Spelling and grammar checks need no setup: open any page with a text area, type a sentence with a misspelling such as "teh", and click the red squiggle under it to see a suggestion card. AI suggestions need a provider. The recommended one is Continue with ChatGPT, on the welcome page or in the extension's settings page under Connection; it signs in with a ChatGPT account and needs no API key. To test without a ChatGPT account, use a free Google Gemini API key from https://aistudio.google.com/apikey, entered under Connection, then Test connection. Chrome's built-in AI needs no key on a recent desktop Chrome. No grammarfree account is needed.
```
