import { rows } from '@/db'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'

/**
 * A new user's company connection the sync could not route (unknown CNPJ)
 * waits in Configurações → Conexões with a suggested space: one click creates
 * the space and routes the connection there, as the user's (manual) choice.
 * Synthetic data only. `E2E_SCREENSHOTS=<dir>` saves the screen for review.
 */

const ITEM = 'e2e-company-item'
const INSTITUTION = 'Feedbank Empresas'
const SUGGESTED = 'Feedbank Comércio E2E'
const shots = process.env.E2E_SCREENSHOTS ?? null

/** Saves the screen for review when `E2E_SCREENSHOTS` names a folder. */
async function snap(page: Page): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/ui13-conexoes.png` })
}

test.describe('company connection', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    const db = adminClient()
    rows(await db.from('bank_feed_items').delete().eq('user_id', user.id).select('item_id'))
    // Spaces are never deleted, only archived.
    rows(
      await db
        .from('spaces')
        .update({ archived_at: new Date().toISOString() })
        .eq('user_id', user.id)
        .neq('kind', 'personal')
        .select('id'),
    )
  })

  test('creates the suggested space in one click and routes the connection to it', async ({
    page,
    user,
  }) => {
    const db = adminClient()
    rows(
      await db
        .from('bank_feed_items')
        .insert({
          user_id: user.id,
          item_id: ITEM,
          space_id: null,
          label: INSTITUTION,
          suggested_space_name: SUGGESTED,
        })
        .select('item_id'),
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/painel#configuracoes/conexoes')
    const settings = page.getByRole('region', { name: 'Conexões' })
    await expect(settings.getByText(INSTITUTION, { exact: true })).toBeVisible()
    await expect(settings.getByText('Conta de empresa', { exact: true })).toBeVisible()
    await snap(page)

    await settings.getByRole('button', { name: `Criar espaço “${SUGGESTED}”` }).click()
    await expect(page.getByText(`Espaço “${SUGGESTED}” criado.`)).toBeVisible()
    await expect(
      settings.getByRole('combobox', { name: `Espaço de ${INSTITUTION}` }),
    ).toContainText(SUGGESTED)
    await expect(settings.getByRole('button', { name: /Criar espaço/ })).toHaveCount(0)

    const [item] = rows(await db.from('bank_feed_items').select('*').eq('user_id', user.id))
    const [space] = rows(
      await db.from('spaces').select('*').eq('user_id', user.id).eq('name', SUGGESTED),
    )
    expect(space).toMatchObject({ kind: 'business', icon: 'building-2', archived_at: null })
    expect(item).toMatchObject({
      space_id: space?.id,
      space_source: 'manual',
      suggested_space_name: null,
    })
  })
})
