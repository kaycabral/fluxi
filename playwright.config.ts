import { readLocalSupabase } from '@cbrl/supabase/local'
import { defineE2EConfig } from '@cbrl/testing/playwright'
import { defineConfig } from '@playwright/test'

import { BASE_URL, E2E_PORT } from './e2e/constants'

// E2E runs against the LOCAL Supabase stack (`pnpm db:start`). Its URL and keys
// come from `supabase status`; setting them on process.env here makes both the
// Next server and the Playwright workers (fixtures seed through the local
// secret key, `e2e/seed.ts`) inherit them. The app itself only gets the public
// URL and publishable key, like production.
const local = readLocalSupabase()
const supabaseEnv = {
  NEXT_PUBLIC_SUPABASE_URL: local.apiUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.publishableKey,
}
Object.assign(process.env, supabaseEnv, { SUPABASE_SECRET_KEY: local.secretKey })

// Parallel-safe: no global wipe, and every worker gets its own user (see
// e2e/fixtures.ts), so workers sharing the local database never clobber each
// other. Auth is opt-in per test (`test.use({ authAsUser: true })`).
// CI serves the production build; the env below is set before `next build`, so
// the NEXT_PUBLIC_* values are inlined for the local stack.
const config = defineE2EConfig({
  port: E2E_PORT,
  devCommand: `pnpm exec next dev -p ${E2E_PORT}`,
  testDir: './src',
  testMatch: '**/_e2e/**/*.spec.ts',
  webServerEnv: {
    ...supabaseEnv,
    ENABLE_TEST_AUTH: 'true',
    NEXT_PUBLIC_SITE_URL: BASE_URL,
  },
})

// The specs count days as the app does without a device time zone (São Paulo).
// On a UTC runner the browser would already be on the next day from 21h on.
export default defineConfig({
  ...config,
  use: { ...config.use, timezoneId: 'America/Sao_Paulo' },
})
