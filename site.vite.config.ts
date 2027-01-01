// Bundles the website's scripts into the staged site (.output/site, written by
// scripts/stage-site.mjs first): the buddy, and (with --mode lab) the unlinked
// buddy lab at /buddy-lab. Nothing is written into site/, which holds sources only.
// publicDir is off so Vite does not copy public/ (the extension icons) into the site.
export default ({ mode }: { mode: string }) => {
  const lab = mode === 'lab';
  return {
    publicDir: false as const,
    esbuild: { jsx: 'automatic' as const, jsxImportSource: 'preact' },
    build: {
      outDir: '.output/site',
      emptyOutDir: false,
      minify: true,
      ...(lab
        ? { lib: { entry: 'src/site/lab.tsx', formats: ['iife' as const], name: 'GrammarfreeBuddyLab', fileName: () => 'buddy-lab.js' } }
        : { rollupOptions: {
            input: { buddy: 'src/site/buddy.tsx', 'home-check': 'src/site/home-check.ts' },
            output: { entryFileNames: '[name].js' },
            preserveEntrySignatures: 'strict' as const,
          } }),
    },
  };
};
