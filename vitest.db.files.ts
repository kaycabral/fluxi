import { afterAll, vi } from 'vitest'

// The adapters get their client from `viewerDb` (`@/lib/db`), which needs the
// request cookies; here it is the client signed in as that test user.
vi.mock('@/lib/db', async () => {
  const { viewerDb } = await import('@/db/test-clients')
  return { viewerDb }
})

afterAll(async () => {
  const { deleteTestUsers } = await import('@/db/test-clients')
  await deleteTestUsers()
})
