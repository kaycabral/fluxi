import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { addDays } from '@/features/ledger/core/payments'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import { materializeBankFeed } from '@e2e/sql'
import type { Page } from '@playwright/test'

/**
 * Categorize once, replicate: a synthetic bank feed with a few "ATM VENEZA"
 * card payments. Categorizing one offers the others (the small ones checked,
 * the big one not), "Fazer isso sozinho" records a rule that categorizes a
 * new similar bank transaction on the next materialization; the rule shows
 * in Configurações → Regras, the account's last digits in Conexões. Then the
 * multi-select of Transações sets the budget group of two entries.
 * `E2E_SCREENSHOTS=<dir>` saves the screens for review.
 */

const ITEM = 'e2e-categorize-item'
const BANK = 'Catbank'
const shots = process.env.E2E_SCREENSHOTS ?? null

async function snap(page: Page, name: string): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/${name}.png` })
}

function created<T>(rows: readonly T[], what: string): T {
  const [row] = rows
  if (row === undefined) throw new Error(`${what} not created`)
  return row
}

test.describe('categorize once, replicate', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    await cleanBankFeed(user.id, [BANK])
  })

  test('applies to similar entries, learns a rule and sets the budget group of a selection', async ({
    page,
    user,
  }) => {
    const db = adminClient()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const today = isoDayOf(new Date())
    const bank = created(
      rows(
        await db
          .from('banks')
          .insert({ ...owner, name: BANK })
          .select('id'),
      ),
      'bank',
    )
    const account = created(
      rows(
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
      ),
      'account',
    )
    rows(
      await db
        .from('bank_feed_items')
        .insert({
          user_id: user.id,
          item_id: ITEM,
          space_id: user.scope.spaceId,
          space_source: 'manual',
          label: BANK,
        })
        .select('item_id'),
    )
    const feed = created(
      rows(
        await db
          .from('bank_feed_accounts')
          .insert({
            ...owner,
            source: 'pluggy',
            external_id: 'e2e-cat-acc',
            item_id: ITEM,
            institution: BANK,
            name: `${BANK} Conta`,
            type: 'BANK',
            subtype: 'CHECKING_ACCOUNT',
            balance_cents: 100000,
            number_hint: '1234',
            account_id: account.id,
            mapping_source: 'manual',
            synced_at: new Date().toISOString(),
          })
          .select('id'),
      ),
      'feed',
    )
    const transaction = (externalId: string, amountCents: number, daysAgo: number) => ({
      ...owner,
      feed_account_id: feed.id,
      external_id: externalId,
      amount_cents: amountCents,
      description: `ATM VENEZA ${externalId}`,
      date: addDays(today, -daysAgo),
      status: 'POSTED',
      category: 'Shopping',
      operation_type: 'CARTAO',
      synced_at: new Date().toISOString(),
    })
    rows(
      await db
        .from('bank_transactions')
        .insert([
          transaction('0001', -1000, 1),
          transaction('0002', -1200, 2),
          transaction('0003', -900, 3),
          transaction('0004', -35000, 4),
        ])
        .select('id'),
    )
    const materialize = () => materializeBankFeed(user.id, user.scope.spaceId, today)
    await materialize()
    const atm = async () =>
      rows(
        await db
          .from('entries')
          .select('*')
          .eq('user_id', user.id)
          .like('description', 'ATM VENEZA %')
          .order('description'),
      )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/painel#configuracoes/conexoes')
    const connections = page.getByRole('region', { name: 'Conexões' })
    await expect(connections.getByText('••1234')).toBeVisible()
    await snap(page, 'ui5-conexoes-hint')

    // Categorize the reference: the similar ones come up.
    await page.goto('about:blank')
    await page.goto('/transacoes')
    // Visible copy only: Cache Components keeps a hidden one (<Activity>).
    await page
      .getByRole('button', { name: 'ATM VENEZA 0001', exact: true })
      .filter({ visible: true })
      .click()
    const sheet = page.getByRole('dialog', { name: 'Editar transação' })
    await sheet.getByLabel('Categoria').click()
    await page.getByRole('option', { name: 'Padaria', exact: true }).click()
    await sheet.getByRole('button', { name: 'Salvar', exact: true }).click()

    const similar = page.getByRole('dialog', { name: 'Aplicar a outras 3 transações parecidas?' })
    await expect(similar).toBeVisible()
    const item = (amount: RegExp) =>
      similar.getByRole('listitem').filter({ hasText: amount }).getByRole('checkbox')
    await expect(item(/12,00/)).toBeChecked()
    await expect(item(/9,00/)).toBeChecked()
    await expect(item(/350,00/)).not.toBeChecked()
    await similar.getByLabel('Fazer isso sozinho daqui para frente').click()
    await snap(page, 'ui5-similar-dialog')
    await similar.getByRole('button', { name: 'Aplicar a 2' }).click()
    await expect(similar).toBeHidden()

    const [padaria] = rows(
      await db
        .from('categories')
        .select('id')
        .eq('user_id', user.id)
        .eq('space_id', user.scope.spaceId)
        .eq('name', 'Padaria'),
    )
    const byDescription = async () =>
      Object.fromEntries((await atm()).map((e) => [e.description, e.category_id]))
    await expect.poll(byDescription).toEqual({
      'ATM VENEZA 0001': padaria?.id,
      'ATM VENEZA 0002': padaria?.id,
      'ATM VENEZA 0003': padaria?.id,
      'ATM VENEZA 0004': null,
    })
    const rules = rows(await db.from('categorization_rules').select('*').eq('user_id', user.id))
    expect(rules).toMatchObject([{ pattern: 'atm veneza', min_cents: 900, max_cents: 1200 }])

    // A new similar transaction arrives: the next materialization categorizes it.
    rows(
      await db
        .from('bank_transactions')
        .insert(transaction('0005', -1100, 0))
        .select('id'),
    )
    await materialize()
    expect((await byDescription())['ATM VENEZA 0005']).toBe(padaria?.id)

    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/regras')
    const rulesDialog = page.getByRole('region', { name: 'Regras' })
    await expect(rulesDialog.getByText('“atm veneza”')).toBeVisible()
    await expect(rulesDialog.getByText(/R\$\s9,00 a R\$\s12,00 → Padaria/)).toBeVisible()
    await snap(page, 'ui5-rules')

    // Multi-select: the budget group of two entries at once.
    await page.goto('about:blank')
    await page.goto('/transacoes')
    await page.getByRole('button', { name: /^Filtros/ }).click()
    await page.getByRole('menuitem', { name: 'Selecionar' }).click()
    await page.getByRole('checkbox', { name: 'Selecionar ATM VENEZA 0004' }).click()
    await page.getByRole('checkbox', { name: 'Selecionar ATM VENEZA 0005' }).click()
    const bar = page.getByRole('toolbar', { name: 'Ações da seleção' })
    await expect(bar).toContainText('2 selecionadas')
    await bar.getByRole('combobox', { name: 'Grupo da seleção' }).click()
    await page.getByRole('option', { name: 'Conforto' }).click()
    await expect(bar).toContainText('Grupo aplicado a 2.')
    await snap(page, 'ui5-multiselect')
    await expect
      .poll(async () =>
        Object.fromEntries((await atm()).map((e) => [e.description, e.budget_group])),
      )
      .toMatchObject({ 'ATM VENEZA 0004': 'comfort', 'ATM VENEZA 0005': 'comfort' })
    const [big] = (await atm()).filter((e) => e.description === 'ATM VENEZA 0004')
    expect(big).toMatchObject({ amount_cents: -35000, category_id: null })
  })
})
