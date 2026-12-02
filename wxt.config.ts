import preact from '@preact/preset-vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: '.',
  vite: ({ mode }) => ({
    plugins: [preact()],
    // `pnpm build:test` (mode test, output .output/chrome-mv3-test) compiles in the reload hook in src/dev/reload.ts.
    define: { __GF_DEV_RELOAD__: JSON.stringify(mode === 'test') },
  }),
  hooks: {
    // The buddy lab (entrypoints/buddy-lab) is a workbench: test and dev builds only, never the store build.
    'entrypoints:resolved': (wxt, entrypoints) => {
      if (wxt.config.mode !== 'production') return;
      for (const e of entrypoints) if (e.name === 'buddy-lab') e.skipped = true;
    },
    // Harper's 20 MB wasm ships as a plain extension file; Vite would inline it as base64 otherwise.
    'build:publicAssets': (_wxt, files) => {
      files.push({
        absoluteSrc: decodeURIComponent(new URL(import.meta.resolve('harper.js/slimBinary')).pathname).replace('slimBinary.js', 'harper_wasm_slim_bg.wasm'),
        relativeDest: 'harper_wasm_slim_bg.wasm',
      });
    },
  },
  manifest: {
    name: 'grammarfree',
    description: 'Grammar, clarity and tone suggestions from the AI you choose. No account, no server.',
    // alarms: wake the toolbar button when a pause ends; contextMenus: right-click "Check with grammarfree".
    permissions: ['storage', 'activeTab', 'alarms', 'contextMenus'],
    // Providers are user-chosen, so endpoints cannot be listed ahead of time.
    // The options page requests access to the configured origin only.
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    // localhost and 127.0.0.1 serve the local models and Sign in with ChatGPT's loopback redirect (http://127.0.0.1:1455/auth/callback).
    // auth.openai.com and api.openai.com are Sign in with ChatGPT: the token exchange and the Responses API.
    host_permissions: ['http://localhost/*', 'http://127.0.0.1/*', 'https://auth.openai.com/*', 'https://api.openai.com/*'],
    // Harper's WebAssembly runs in the background worker.
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    web_accessible_resources: [{ resources: ['fonts/*.woff2'], matches: ['<all_urls>'] }],
    icons: { 16: 'icon-16.png', 32: 'icon-32.png', 48: 'icon-48.png', 128: 'icon-128.png' },
    action: { default_title: 'grammarfree', default_icon: { 16: 'icon-16.png', 32: 'icon-32.png', 48: 'icon-48.png' } },
    commands: {
      'open-assistant': { suggested_key: { default: 'Alt+Shift+G' }, description: 'Open the writing assistant for the focused field' },
      'check-page': { suggested_key: { default: 'Alt+Shift+K' }, description: 'Check the focused field again and show its suggestions' },
    },
  },
});
