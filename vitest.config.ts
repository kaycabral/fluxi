import { coverageBase } from '@cbrl/testing/vitest'
import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(here, 'src'),
      // Adapters import `server-only`; outside Next it throws.
      'server-only': require.resolve('@cbrl/testing/vitest/server-only-shim'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    // The ledger UI tests drive whole Radix flows (sheet → select → dialog).
    testTimeout: 15_000,
    // `readBackend` (`@cbrl/next/server`) logs through `@cbrl/log`: inlining the
    // package lets `vi.mock('@cbrl/log')` reach its import. `@cbrl/supabase/server`
    // imports `server-only`: inlined, it gets the shim above.
    server: { deps: { inline: ['@cbrl/next', '@cbrl/supabase'] } },
    include: ['src/**/*.test.{ts,tsx}'],
    // The database suite needs the local Supabase stack (`vitest.db.config.ts`).
    exclude: [...configDefaults.exclude, 'src/**/*.db.test.ts'],
    // Unit-coverage ratchet (autoUpdate = one-way, só sobe). O seed honesto é
    // gravado pelo primeiro run com --coverage; piso anti-regressão depois.
    // Re-semeado ao criar o fluxi a partir do baseline do imovil (sem o domínio).
    coverage: {
      ...coverageBase(),
      // `src/db` and the feature adapters are proven against the local stack
      // (pgTAP, `vitest.db.config.ts`), not by this one:
      // counting their queries here would only dilute the ratchet.
      exclude: [...coverageBase().exclude, 'src/db/**', 'src/features/*/adapters/**'],
      thresholds: {
        statements: 99.67,
        branches: 97.08,
        functions: 99.79,
        lines: 99.89,
        autoUpdate: true,
      },
    },
  },
})
