# Security Policy

## Reporting a vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately using one of these channels:

1. **GitHub Security Advisories** *(preferred)*: [Report a vulnerability](https://github.com/grammarfree/grammarfree/security/advisories/new)
2. **Email**: [support@grammarfree.co](mailto:support@grammarfree.co)

Please include:

- A clear description of the issue and its potential impact.
- Minimal reproduction steps (using sample text — never include real API keys or private writing).
- Chrome version and grammarfree version.

We aim to acknowledge reports within 3 business days and coordinate a fix before public disclosure.

## Supported versions

Security fixes are released for the latest version on the `main` branch and latest GitHub Release / Chrome Web Store listing.

| Version | Supported |
| :--- | :--- |
| Latest (`0.1.x`) | Yes |
| Older versions | No |

## Security architecture highlights

- **No relay server or remote code**: Everything grammarfree executes ships inside the extension bundle. AI requests go directly from Chrome to the user's configured provider.
- **Isolated credential storage**: `chrome.storage.local` is restricted to `TRUSTED_CONTEXTS`, preventing web pages and content scripts from reading stored API keys or ChatGPT sign-in tokens directly.
- **Minimal session state**: Toolbar badge state stores hostnames only (never paths or query parameters) in `chrome.storage.session`.
- **Sensitive field exclusions**: Password, email, number, read-only, disabled, and opted-out fields (`data-grammarfree="off"`, `spellcheck="false"`, `data-gramm="false"`) are never read.
