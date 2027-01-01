import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { addDays } from '@/features/ledger/core/payments'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'

/**
 * "Patrimônio": what the banks say one owns and owes, the investment linked to
 * a goal, its maturity on the calendar and the warnings of the dashboard.
 * `E2E_SCREENSHOTS=<dir>` saves the screens for review.
 */

const BANK = 'Assetbank'
const shots = process.env.E2E_SCREENSHOTS ?? null
const SIZES = [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1280, height: 800 }],
] as const

async function snap(page: Page, name: string): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true })
}

function idOf(created: readonly { id: string }[]): string {
  const [row] = created
  if (row === undefined) throw new Error('not created')
  return row.id
}

test.describe('assets', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    const db = adminClient()
    const { spaceId } = user.scope
    await db.from('bank_investments').delete().eq('space_id', spaceId).throwOnError()
    await db.from('bank_loans').delete().eq('space_id', spaceId).throwOnError()
    await db.from('goals').delete().eq('space_id', spaceId).throwOnError()
    await cleanBankFeed(user.id, [BANK])
  })

  test('shows what one owns and owes, warns, and links an investment to a goal', async ({
    page,
    user,
  }) => {
    const db = adminClient()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const today = isoDayOf(new Date())
    const soon = addDays(today, 1)
    const bank = idOf(
      rows(
        await db
          .from('banks')
          .insert({ ...owner, name: BANK })
          .select('id'),
      ),
    )
    const account = async (name: string, type: 'checking' | 'credit', cents: number) =>
      idOf(
        rows(
          await db
            .from('accounts')
            .insert({ ...owner, bank_id: bank, name, type, opening_balance_cents: cents })
            .select('id'),
        ),
      )
    // R$ 1.000,00 today, with what was redeemed below.
    const checking = await account('Conta', 'checking', 28_000)
    const card = await account('Platinum', 'credit', 0)
    await db
      .from('bank_feed_accounts')
      .insert({
        ...owner,
        source: 'pluggy',
        external_id: 'e2e-card',
        item_id: 'e2e-item',
        institution: BANK,
        name: 'Platinum',
        type: 'CREDIT',
        subtype: 'CREDIT_CARD',
        balance_cents: 0,
        synced_at: new Date().toISOString(),
        account_id: card,
        mapping_source: 'manual',
        credit_limit_cents: 500_000,
        available_limit_cents: 60_000,
      })
      .throwOnError()
    await db
      .from('entries')
      .insert({
        ...owner,
        kind: 'expense',
        description: 'Aluguel',
        amount_cents: -180_000,
        account_id: checking,
        start_month: `${soon.slice(0, 7)}-01`,
        day: Number(soon.slice(8, 10)),
        recurrence: 'none',
      })
      .throwOnError()
    const cdb = {
      ...owner,
      source: 'pluggy',
      institution: BANK,
      rate_percent: 100,
      rate_type: 'CDI',
    }
    await db
      .from('bank_investments')
      .insert([
        {
          ...cdb,
          external_id: 'a',
          name: 'CDB Exemplo',
          balance_cents: 1_065_000,
          invested_cents: 1_000_000,
          profit_cents: 65_000,
          average_cents: 1_000_000,
          first_on: addDays(today, -180),
          last_on: today,
          due_on: soon,
        },
        {
          ...cdb,
          external_id: 'b',
          name: 'CDB antigo',
          balance_cents: 0,
          invested_cents: 200_000,
          profit_cents: 4_200,
          average_cents: 200_000,
          first_on: addDays(today, -200),
          last_on: addDays(today, -120),
        },
      ])
      .throwOnError()
    const investment = idOf(
      rows(
        await db
          .from('bank_investments')
          .select('id')
          .eq('space_id', user.scope.spaceId)
          .eq('external_id', 'a'),
      ),
    )
    const feed = idOf(
      rows(
        await db
          .from('bank_feed_accounts')
          .insert({
            ...owner,
            source: 'pluggy',
            external_id: 'e2e-checking',
            item_id: 'e2e-item',
            institution: BANK,
            name: 'Conta',
            type: 'BANK',
            subtype: 'CHECKING_ACCOUNT',
            balance_cents: 0,
            synced_at: new Date().toISOString(),
            account_id: checking,
            mapping_source: 'manual',
          })
          .select('id'),
      ),
    )
    const redeemedOn = addDays(today, -40)
    const credit = idOf(
      rows(
        await db
          .from('bank_transactions')
          .insert({
            ...owner,
            feed_account_id: feed,
            external_id: 'e2e-redeemed',
            date: redeemedOn,
            amount_cents: 72_000,
            description: 'RESGATE CDB',
            status: 'POSTED',
            synced_at: new Date().toISOString(),
          })
          .select('id'),
      ),
    )
    const entry = idOf(
      rows(
        await db
          .from('entries')
          .insert({
            ...owner,
            kind: 'income',
            description: 'RESGATE CDB',
            amount_cents: 72_000,
            account_id: checking,
            start_month: `${redeemedOn.slice(0, 7)}-01`,
            day: Number(redeemedOn.slice(8, 10)),
            recurrence: 'none',
          })
          .select('id'),
      ),
    )
    await db
      .from('bank_entry_links')
      .insert({ ...owner, bank_transaction_id: credit, entry_id: entry })
      .throwOnError()
    const move = { ...owner, investment_id: investment }
    await db
      .from('bank_investment_moves')
      .insert([
        {
          ...move,
          on_date: addDays(today, -180),
          redeemed: false,
          gross_cents: 1_050_000,
          net_cents: 1_050_000,
        },
        {
          ...move,
          on_date: redeemedOn,
          redeemed: true,
          gross_cents: 51_500,
          net_cents: 51_000,
          bank_transaction_id: credit,
        },
      ])
      .throwOnError()
    await db
      .from('bank_loans')
      .insert({
        ...owner,
        source: 'pluggy',
        institution: BANK,
        external_id: 'l',
        name: 'Capital de giro',
        contract_cents: 3_000_000,
        paid_cents: 1_372_000,
        remaining_cents: 2_100_000,
        installment_cents: 98_000,
        installments_total: 48,
        installments_paid: 14,
        yearly_cost: 0.31,
        ends_on: '2029-10-10',
      })
      .throwOnError()
    await db
      .from('goals')
      .insert({
        ...owner,
        name: 'Reserva',
        kind: 'emergency',
        budget_group: 'investment',
        target_cents: 2_000_000,
        monthly_cents: 50_000,
        start_month: `${today.slice(0, 7)}-01`,
      })
      .throwOnError()

    for (const [name, size] of SIZES) {
      await page.setViewportSize(size)
      await page.goto('/painel')
      const warnings = page.getByRole('group', { name: 'Avisos' })
      await expect(warnings).toContainText('faltam R$ 800,00')
      await expect(warnings).toContainText('88% do limite usado')
      await expect(page.getByRole('link', { name: /^Investimentos .* Dívidas/ })).toBeVisible()
      await snap(page, `painel-${name}`)
      await page.goto(`/transacoes?data=${soon}&modo=dia`)
      await expect(page.getByRole('link', { name: 'Vence: CDB Exemplo' }).first()).toBeVisible()
      await snap(page, `vencimento-${name}`)
      await page.goto('/patrimonio')
      await expect(page.getByText(/14 de 48 parcelas pagas/)).toBeVisible()
      await snap(page, `patrimonio-${name}`)
      await page.getByRole('button', { name: /CDB Exemplo/ }).click()
      await expect(page.getByRole('combobox', { name: 'Objetivo' })).toBeVisible()
      await snap(page, `investimento-${name}`)
    }

    const dialog = page.getByRole('dialog', { name: 'CDB Exemplo' })
    await dialog.getByRole('combobox', { name: 'Objetivo' }).click()
    await page.getByRole('option', { name: 'Reserva' }).click()
    await dialog.getByRole('button', { name: 'Salvar' }).click()
    await expect(dialog).toBeHidden()
    await page.goto('/patrimonio')
    await page.getByRole('button', { name: /CDB Exemplo/ }).click()
    await dialog.getByRole('link', { name: /^Resgate em .*somado a outros do dia/ }).click()
    await expect(page).toHaveURL(/\/transacoes\?modo=programacao&data=/)
    await expect(page.getByText('RESGATE CDB').first()).toBeVisible()
    await expect(dialog).toBeHidden()
    await snap(page, 'resgate')
    await page.goto('/objetivos')
    await expect(page.getByText(/R\$ 11 mil de R\$ 20 mil/).first()).toBeVisible()
  })
})
