import { readLocalSupabase } from '@cbrl/supabase/local'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

import { testDatabaseUrl } from './src/db/test-database'

const here = path.dirname(fileURLToPath(import.meta.url))

// Postgres suite of the bank sync (`src/**/*.pg.test.ts`): the sync module runs
// on postgres.js as `fluxi_sync`, exactly as the Edge Function does, against a
// REAL database so constraints and the SQL functions are proven natively, but
// NEVER the dev database: it truncates every table and deletes every auth
// user between tests. `POSTGRES_URL` (else the local Supabase stack) only
// names the server; the suite always runs on its own `fluxi_test` database
// there, created + migrated from `supabase/migrations` by `vitest.pg.setup.ts`.
// Files share that database, hence no file parallelism.
const ownerUrl = testDatabaseUrl(process.env.POSTGRES_URL || readLocalSupabase().dbUrl)
process.env.POSTGRES_URL = ownerUrl

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(here, 'src') },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.pg.test.ts'],
    globalSetup: ['./vitest.pg.setup.ts'],
    setupFiles: ['./vitest.pg.files.ts'],
    env: { POSTGRES_URL: ownerUrl },
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
})
