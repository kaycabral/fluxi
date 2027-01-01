import { askForAccess } from '@/features/agents/adapters/test-agent'
import { readLocalSupabase } from '@cbrl/supabase/local'
import { expect, test } from '@e2e/fixtures'

const { apiUrl } = readLocalSupabase()

/**
 * Anyone connects an agent to their own money. What it does once in, and that
 * the system stays closed, is proven in `server.db.test.ts`.
 */
test.describe('connecting an agent', () => {
  test('asks for the login first, and comes back', async ({ page }) => {
    const { authorizationId } = await askForAccess(apiUrl, 'Agente de teste')
    const here = `/oauth/consent?authorization_id=${authorizationId}`
    await page.goto(here)
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent(here)}`)
  })

  test.describe('signed in', () => {
    test.use({ authAsUser: true })

    test('asks anyone what the agent may do, starting from the least', async ({ page }) => {
      const { authorizationId } = await askForAccess(apiUrl, 'Agente de teste')
      await page.goto(`/oauth/consent?authorization_id=${authorizationId}`)
      await expect(page.getByRole('heading', { name: 'Conectar “Agente de teste”?' })).toBeVisible()
      await expect(page.getByRole('radio', { name: /^Só consultar/ })).toBeChecked()
      await page.goto('/painel#configuracoes/agentes')
      await expect(page.getByRole('link', { name: 'Conectar' })).toBeVisible()
    })
  })
})
