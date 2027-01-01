import { rows } from '@/db'
import { monthOf } from '@/features/ledger/core/format'
import { addMonths } from '@/features/ledger/core/month'
import { expect, test } from '@e2e/fixtures'
import { expectHydrated } from '@e2e/hydration'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'

const THIS_MONTH = monthOf(new Date())

test.describe('transactions', () => {
  test.use({ authAsUser: true })

  test.beforeEach(async ({ user }) => {
    const db = adminClient()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const [bank] = rows(
      await db
        .from('banks')
        .insert({ ...owner, name: 'Banco E2E' })
        .select('id'),
    )
    if (bank === undefined) throw new Error('bank not created')
    const [account] = rows(
      await db
        .from('accounts')
        .insert({
          ...owner,
          bank_id: bank.id,
          name: 'Conta E2E',
          type: 'checking',
          opening_balance_cents: 0,
        })
        .select('id'),
    )
    if (account === undefined) throw new Error('account not created')
    const purchase = (description: string, monthsAway: number) => ({
      ...owner,
      kind: 'expense' as const,
      description,
      amount_cents: -1000,
      account_id: account.id,
      budget_group: 'essential',
      start_month: `${addMonths(THIS_MONTH, monthsAway)}-01`,
      day: 10,
      recurrence: 'none' as const,
    })
    rows(
      await db
        .from('entries')
        .insert([
          purchase('Geladeira antiga', -30),
          purchase('Compra passada', -1),
          purchase('Compra futura', 1),
        ])
        .select('id'),
    )
  })

  test.afterEach(async ({ user }) => {
    const db = adminClient()
    rows(await db.from('entries').delete().eq('user_id', user.id).select('id'))
    rows(await db.from('accounts').delete().eq('user_id', user.id).select('id'))
    rows(await db.from('banks').delete().eq('user_id', user.id).select('id'))
  })

  /** The rows on screen with this name (Cache Components keeps hidden copies). */
  const rowsOf = (page: Page, name: string) =>
    page.getByTitle(new RegExp(`^${name}`)).filter({ visible: true })

  test('nothing typed: every transaction, the old ones read behind', async ({ page }) => {
    const older = page.waitForResponse((r) => r.url().includes('/api/ledger/older'))
    await page.goto('/transacoes?q=')
    await expect(rowsOf(page, 'Compra passada')).toBeVisible()
    expect((await older).status()).toBe(200)
    // The first purchase, 30 months ago, and one ahead: one scroll, in order, with no pages.
    await expect(rowsOf(page, 'Geladeira antiga')).toBeVisible()
    await expect(rowsOf(page, 'Compra futura')).toBeVisible()
    const names = await page.getByTitle(/^(Compra|Geladeira)/).allTextContents()
    expect(names[0]).toContain('Geladeira antiga')
    expect(names.at(-1)).toContain('Compra futura')
  })

  test('finds any date whatever the filters and the months loaded', async ({ page }) => {
    // The background reading of the history never answers.
    await page.route('**/api/ledger/older*', (route) => route.abort())
    await page.goto('/transacoes?modo=mes&tipo=income&q=antiga')
    await expect(rowsOf(page, 'Geladeira antiga')).toBeVisible()
    await expect(rowsOf(page, 'Compra passada')).toHaveCount(0)

    await page.goto('/transacoes?q=compra')
    await expect(rowsOf(page, 'Compra futura')).toBeVisible()
    await expect(rowsOf(page, 'Compra passada')).toBeVisible()
    // By the value on the row (R$ 10,00), the old one too.
    await page.goto('/transacoes?q=R%24+10%2C00')
    await expect(rowsOf(page, 'Geladeira antiga')).toBeVisible()
    await expect(rowsOf(page, 'Compra passada')).toBeVisible()
    // One letter off.
    await page.goto('/transacoes?q=geladeyra')
    await expect(rowsOf(page, 'Geladeira antiga')).toBeVisible()
    await expect(page.getByText(/^Nada com “geladeyra”/)).toBeVisible()

    // The palette asks the database too.
    await page.goto('/painel')
    await expectHydrated(page.getByRole('main'))
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox').fill('geladeira')
    await expect(page.getByRole('option', { name: /Geladeira antiga/ })).toBeVisible()
  })
})
