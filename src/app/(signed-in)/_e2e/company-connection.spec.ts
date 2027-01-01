import { rows } from '@/db'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

/**
 * A company's connection lives in the company's space only: Configurações →
 * Conexões of the personal space never shows it, and nothing offers to move it
 * there nor a person's into it. Synthetic data only.
 */

const ITEM = 'e2e-company-item'
const INSTITUTION = 'Feedbank Empresas'
const COMPANY = 'Feedbank Comércio E2E'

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

  test('stays in the space of the company, where nothing else goes', async ({ page, user }) => {
    const db = adminClient()
    const space = { id: randomUUID() }
    rows(
      await db
        .from('spaces')
        .insert([
          { ...space, user_id: user.id, name: COMPANY, kind: 'business', icon: 'building-2' },
          {
            id: randomUUID(),
            user_id: user.id,
            name: 'Viagem E2E',
            kind: 'business',
            icon: 'plane',
          },
        ])
        .select('id'),
    )
    rows(
      await db
        .from('bank_feed_items')
        .insert(
          [
            { item_id: ITEM, space_id: space.id, label: INSTITUTION },
            { item_id: `${ITEM}-person`, space_id: user.scope.spaceId, label: 'Feedbank Pessoa' },
          ].map((item) => ({ ...item, user_id: user.id, space_source: 'auto' })),
        )
        .select('item_id'),
    )
    rows(
      await db
        .from('bank_feed_accounts')
        .insert({
          user_id: user.id,
          space_id: space.id,
          item_id: ITEM,
          source: 'pluggy',
          external_id: `${ITEM}-account`,
          institution: INSTITUTION,
          name: 'Feedbank',
          type: 'BANK',
          subtype: 'CHECKING_ACCOUNT',
          holder_type: 'company',
          balance_cents: 0,
          synced_at: new Date().toISOString(),
        })
        .select('id'),
    )
    const connections = async (target: Page, spaceId: string) => {
      await target
        .context()
        .addCookies([{ name: 'fluxi_space', value: spaceId, url: new URL(target.url()).origin }])
      await target.goto('about:blank')
      await target.goto('/painel#configuracoes/conexoes')
      return target.getByRole('region', { name: 'Conexões e contas' })
    }

    await page.goto('/painel')
    const personal = await connections(page, user.scope.spaceId)
    await expect(personal.getByText('Feedbank Pessoa', { exact: true })).toBeVisible()
    await expect(personal.getByText(INSTITUTION, { exact: true })).toHaveCount(0)

    const company = await connections(page, space.id)
    await expect(company.getByText(INSTITUTION, { exact: true })).toBeVisible()
    // The only place it can be: nothing to choose.
    await expect(company.getByRole('combobox', { name: /^Espaço de/ })).toHaveCount(0)

    // A person's connection goes to the space made by hand, never to the company's.
    const mine = await connections(page, user.scope.spaceId)
    await mine.getByRole('combobox', { name: 'Espaço de Feedbank Pessoa' }).click()
    await expect(page.getByRole('option', { name: 'Viagem E2E' })).toBeVisible()
    await expect(page.getByRole('option', { name: COMPANY })).toHaveCount(0)
  })
})
