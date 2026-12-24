import { rows } from '@/db'
import { monthOf } from '@/features/ledger/core/format'
import { addMonths } from '@/features/ledger/core/month'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'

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

  test('opens on the latest, reads the old ones behind and stops today', async ({ page }) => {
    const older = page.waitForResponse((r) => r.url().includes('/api/ledger/older'))
    await page.goto('/transacoes')
    const row = (name: string) =>
      page.getByRole('listitem').filter({ hasText: name, visible: true })
    await expect(row('Compra passada')).toBeVisible()
    expect((await older).status()).toBe(200)
    // The first purchase, 30 months ago, arrives on its own, below the latest.
    await expect(row('Geladeira antiga')).toBeVisible()
    const names = await page
      .getByRole('listitem')
      .filter({ hasText: /Compra|Geladeira/, visible: true })
      .allTextContents()
    expect(names[0]).toContain('Compra passada')
    await expect(row('Compra futura')).toHaveCount(0)

    // A period reaches the days ahead.
    await page.goto(`/transacoes?de=${addMonths(THIS_MONTH, 1)}-01`)
    await expect(row('Compra futura')).toBeVisible()
    await expect(row('Compra passada')).toHaveCount(0)
  })
})
