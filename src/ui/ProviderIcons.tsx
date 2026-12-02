import type { ProviderKind } from '../core/types';

/*
  Each provider's own logo, from src/ui/logos (see the README there). The website draws the
  same files through `<!--gf:logo name-->` in scripts/stage-site.mjs, so the two never drift.
*/
const FILES = import.meta.glob<string>('./logos/*.svg', { query: '?raw', import: 'default', eager: true });
const LOGOS = new Map(Object.entries(FILES).map(([path, svg]) => [path.slice('./logos/'.length, -'.svg'.length), svg.trim()]));

// Gradient ids must be unique per copy on the page.
let copies = 0;

export function ProviderIcon({ kind, size = 18 }: { kind: ProviderKind; size?: number }) {
  const svg = LOGOS.get(kind) ?? LOGOS.get('openai-compatible')!;
  const html = svg
    .replace(/__ID__/g, `p${++copies}`)
    .replace('<svg ', `<svg width="${size}" height="${size}" aria-hidden="true" focusable="false" `);
  return <span class="gf-provider-logo" style={{ display: 'inline-flex', flex: 'none' }} dangerouslySetInnerHTML={{ __html: html }} />;
}
