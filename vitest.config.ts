import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __GF_DEV_RELOAD__: 'false' },
  // Agent worktrees under .claude hold whole copies of the repository.
  // Frame-stepping buddy continuity tests can exceed Vitest's 5s default on contended or 2-core CI runners.
  test: { exclude: [...configDefaults.exclude, '.claude/**'], testTimeout: 60_000 },
});
