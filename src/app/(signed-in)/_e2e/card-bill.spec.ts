import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { addDays } from '@/features/ledger/core/payments'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'

/**
 * The forecast of a card's bill, as the sync writes it: a transfer from the
 * account that pays it, planned on its due date and explained in the sheet.
 * `E2E_SCREENSHOTS=<dir>` saves the screens for review.
 */

const BANK = 'Billbank'
const shots = process.env.E2E_SCREENSHOTS ?? null

async function snap(page: Page, name: string): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/${name}.png` })
}

function idOf(created: readonly { id: string }[]): string {
  const [row] = created
  if (row === undefined) throw new Error('not created')
  return row.id
}

test.describe('card bill forecast', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    await cleanBankFeed(user.id, [BANK])
  })

  test('shows the bill as a planned transfer', async ({ page, user }) => {
    const db = adminClient()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const dueOn = addDays(isoDayOf(new Date()), 1)
    const bank = idOf(
      rows(
        await db
          .from('banks')
          .insert({ ...owner, name: BANK })
          .select('id'),
      ),
    )
    const account = async (name: string, type: 'checking' | 'credit') =>
      idOf(
        rows(
          await db
            .from('accounts')
            .insert({ ...owner, bank_id: bank, name, type, opening_balance_cents: 0 })
            .select('id'),
        ),
      )
    const checking = await account('Conta', 'checking')
    const card = await account('Platinum', 'credit')
    const { error } = await db.rpc('bank_sync_apply_bills', {
      p_user: user.id,
      p_space: user.scope.spaceId,
      p_today: isoDayOf(new Date()),
      p_bills: [
        {
          account_id: card,
          payer_id: checking,
          description: 'Fatura Platinum',
          bill_month: `${dueOn.slice(0, 7)}-01`,
          due_on: dueOn,
          amount_cents: 123456,
        },
      ],
    })
    expect(error).toBeNull()

    for (const [name, size] of [
      ['phone', { width: 390, height: 844 }],
      ['desktop', { width: 1280, height: 800 }],
    ] as const) {
      await page.setViewportSize(size)
      await page.goto(`/transacoes?data=${dueOn}`)
      await page
        .getByRole('button', { name: /Fatura Platinum/ })
        .first()
        .click()
      const details = page.getByRole('dialog', { name: 'Transação', exact: true })
      await expect(details).toContainText('1.234,56')
      await expect(details.getByText(/^Previsão da fatura pelo que/)).toBeVisible()
      await snap(page, `fatura-${name}`)
      await details.getByRole('button', { name: 'Editar', exact: true }).click()
      const sheet = page.getByRole('dialog', { name: 'Editar transação' })
      await expect(sheet.getByLabel('Valor')).toHaveValue('1.234,56')
      await snap(page, `fatura-${name}-form`)
    }
  })
})
