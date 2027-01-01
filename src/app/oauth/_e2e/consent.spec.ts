import { askForAccess } from '@/features/agents/adapters/test-agent'
import { readLocalSupabase } from '@cbrl/supabase/local'
import { expect, test } from '@e2e/fixtures'

const { apiUrl } = readLocalSupabase()

/**
 * Agents are only for who runs Fluxi, whom the `mcp` function knows. What they
 * do once in is proven in `server.db.test.ts`; here, that no one else gets in.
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

    test('offers nothing to who does not run Fluxi', async ({ page }) => {
      const { authorizationId } = await askForAccess(apiUrl, 'Agente de teste')
      await page.goto(`/oauth/consent?authorization_id=${authorizationId}`)
      await expect(page.getByRole('heading', { name: /não encontrada/i })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Conectar' })).toBeHidden()
      await page.goto('/painel#configuracoes')
      await expect(page.getByText('Agentes de IA')).toBeHidden()
    })
  })
})
