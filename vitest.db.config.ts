import { readLocalSupabase } from '@cbrl/supabase/local'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'

// Data API integration suite (`src/**/*.db.test.ts`) against the LOCAL stack
// (`pnpm db:start`): URL and keys come from `supabase status`, so it can never
// point anywhere else. The adapters run as real signed-in users (`viewerDb` is
// swapped for `src/db/test-clients.ts` in `vitest.db.files.ts`); each test
// creates its own users and never truncates, so the dev data is safe.
const local = readLocalSupabase()
const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(here, 'src'),
      // Adapters import `server-only`; outside Next it throws.
      'server-only': require.resolve('@cbrl/testing/vitest/server-only-shim'),
    },
  },
  test: {
    environment: 'node',
    // `readBackend` (`@cbrl/next/server`) imports Next internals; inline it like the unit suite.
    server: { deps: { inline: ['@cbrl/next'] } },
    include: ['src/**/*.db.test.ts'],
    exclude: [...configDefaults.exclude],
    setupFiles: ['./vitest.db.files.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: local.apiUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.publishableKey,
      SUPABASE_SECRET_KEY: local.secretKey,
    },
  },
})
