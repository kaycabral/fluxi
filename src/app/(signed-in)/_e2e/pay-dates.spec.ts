import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { addMonths, monthToDate } from '@/features/ledger/core/month'
import { addDays } from '@/features/ledger/core/payments'
import type { Scope } from '@/features/spaces/core/space'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'

const TODAY = isoDayOf(new Date())
// Overdue, so the "Contas" widget opens on its tab.
const DUE = addDays(TODAY, -5)
// "Outra data…" picks the 1st of the previous month.
const PICKED = `${addMonths(TODAY.slice(0, 7), -1)}-01`

/** A one-off bill due 5 days ago; returns its entry id. */
async function seedOverdueBill(scope: Scope, description: string): Promise<string> {
  const db = adminClient()
  const owner = { user_id: scope.userId, space_id: scope.spaceId }
  const [bank] = rows(
    await db
      .from('banks')
      .insert({ ...owner, name: `Banco ${description}` })
      .select('id'),
  )
  if (bank === undefined) throw new Error('bank not created')
  const [account] = rows(
    await db
      .from('accounts')
      .insert({
        ...owner,
        bank_id: bank.id,
        name: 'Conta',
        type: 'checking',
        opening_balance_cents: 0,
      })
      .select('id'),
  )
  if (account === undefined) throw new Error('account not created')
  const [entry] = rows(
    await db
      .from('entries')
      .insert({
        ...owner,
        kind: 'expense',
        description,
        amount_cents: -12300,
        account_id: account.id,
        budget_group: 'essential',
        start_month: monthToDate(DUE.slice(0, 7)),
        day: Number(DUE.slice(8, 10)),
        recurrence: 'none',
      })
      .select('id'),
  )
  if (entry === undefined) throw new Error('entry not created')
  return entry.id
}

async function paidOnOf(scope: Scope, entryId: string): Promise<string | undefined> {
  const [row] = rows(
    await adminClient()
      .from('occurrence_payments')
      .select('paid_on')
      .eq('entry_id', entryId)
      .eq('user_id', scope.userId),
  )
  return row?.paid_on
}

test.describe('pay button dates', () => {
  test.use({ authAsUser: true })

  test('marks a bill paid "Ontem" from the Contas widget', async ({ page, user }) => {
    const entryId = await seedOverdueBill(user.scope, 'Boleto ontem E2E')
    await page.goto('/painel')
    await page.getByRole('button', { name: 'Mais opções: Boleto ontem E2E' }).click()
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: /No vencimento/ })).toBeVisible()
    await menu.getByRole('menuitem', { name: /Ontem/ }).click()
    await expect(page.getByRole('button', { name: 'Mais opções: Boleto ontem E2E' })).toHaveCount(0)
    await expect.poll(() => paidOnOf(user.scope, entryId)).toBe(addDays(TODAY, -1))
  })

  test('"Outra data…" keeps the calendar open and pays on the picked day', async ({
    page,
    user,
  }) => {
    const entryId = await seedOverdueBill(user.scope, 'Boleto outra data E2E')
    await page.goto('/painel')
    await page.getByRole('button', { name: 'Mais opções: Boleto outra data E2E' }).click()
    await page.getByRole('menuitem', { name: /Outra data/ }).click()
    const picker = page.getByRole('dialog', { name: 'Pago em' })
    // The bug: the popover closed right after opening (never became visible).
    await expect(picker).toBeVisible()
    await expect(page.getByRole('menu')).toHaveCount(0)
    // Future days are disabled; go back a month and pick its 1st.
    await picker.getByRole('button', { name: /anterior/i }).click()
    await picker.locator(`[data-day="${PICKED}"] button`).first().click()
    await expect(picker).toHaveCount(0)
    await expect.poll(() => paidOnOf(user.scope, entryId)).toBe(PICKED)
  })
})
