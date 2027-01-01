import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { addDays } from '@/features/ledger/core/payments'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import { materializeBankFeed } from '@e2e/sql'
import type { Page } from '@playwright/test'

/**
 * The merchant is extra information: a bank entry keeps the bank's
 * description ("Compra no débito autorizada") and shows the merchant Pluggy
 * identified next to it, in Transações and in the sheet.
 * `E2E_SCREENSHOTS=<dir>` saves the screens for review.
 */

const ITEM = 'e2e-merchant-item'
const BANK = 'Merchbank'
const GENERIC = 'Compra no débito autorizada'
const shots = process.env.E2E_SCREENSHOTS ?? null

async function snap(page: Page, name: string): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/${name}.png` })
}

function created<T>(rows: readonly T[], what: string): T {
  const [row] = rows
  if (row === undefined) throw new Error(`${what} not created`)
  return row
}

test.describe('merchant as extra information', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    await cleanBankFeed(user.id, [BANK])
  })

  test('keeps the bank description and shows the merchant next to it', async ({ page, user }) => {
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
            external_id: 'e2e-merchant-acc',
            item_id: ITEM,
            institution: BANK,
            name: `${BANK} Conta`,
            type: 'BANK',
            subtype: 'CHECKING_ACCOUNT',
            balance_cents: 100000,
            account_id: account.id,
            mapping_source: 'manual',
            synced_at: new Date().toISOString(),
          })
          .select('id'),
      ),
      'feed',
    )
    rows(
      await db
        .from('bank_transactions')
        .insert(
          [
            { external_id: 'm1', amount_cents: -1250, merchant_name: 'Padaria Veneza', daysAgo: 1 },
            {
              external_id: 'm2',
              amount_cents: -4890,
              merchant_name: 'Drogaria Central',
              daysAgo: 2,
            },
            { external_id: 'm3', amount_cents: -990, merchant_name: null, daysAgo: 3 },
            {
              external_id: 'm4',
              amount_cents: -15000,
              merchant_name: null,
              counterparty_name: 'Maria da Silva',
              counterparty_document: '123.456.789-09',
              party_key: `p:${'a'.repeat(64)}`,
              occurred_at: `${addDays(today, -4)}T17:32:00Z`,
              description: 'Pix enviado',
              daysAgo: 4,
            },
          ].map(({ daysAgo, ...t }) => ({
            ...owner,
            description: GENERIC,
            ...t,
            feed_account_id: feed.id,
            date: addDays(today, -daysAgo),
            status: 'POSTED',
            category: 'Shopping',
            operation_type: 'CARTAO',
            synced_at: new Date().toISOString(),
          })),
        )
        .select('id'),
    )
    await materializeBankFeed(user.id, user.scope.spaceId, today)
    const links = rows(await db.from('bank_entry_links').select('entry_id').eq('user_id', user.id))
    const linkedIds = links.flatMap((l) => (l.entry_id === null ? [] : [l.entry_id]))
    const own = rows(
      await db.from('entries').select('description').eq('user_id', user.id).in('id', linkedIds),
    )
    expect(own.map((e) => e.description).sort()).toEqual([GENERIC, GENERIC, GENERIC, 'Pix enviado'])

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/transacoes?q=')
    const found = (text: string | RegExp) =>
      page.getByRole('region').getByRole('button', { name: text }).filter({ visible: true })
    // Search finds the merchant, and the row says which it is.
    const search = page.getByRole('searchbox', { name: 'Buscar transações' })
    await search.fill('padaria veneza')
    await search.press('Enter')
    const row = found(/Padaria Veneza/)
    await expect(row).toContainText(GENERIC)
    // A Pix shows who received it (the bank's description stays).
    await search.fill('maria silva')
    await search.press('Enter')
    const pix = found(/Maria da Silva/)
    await expect(pix).toContainText('Pix enviado')
    await search.fill('drogaria')
    await search.press('Enter')
    await expect(found(/Drogaria Central/)).toBeVisible()
    await expect(row).toBeHidden()
    // A typo finds the nearest word, and says so.
    await search.fill('padaria venesa')
    await search.press('Enter')
    await expect(row).toBeVisible()
    await expect(page.getByText(/^Nada com “padaria venesa”/)).toBeVisible()
    await snap(page, 'ui10-transacoes')

    await row.click()
    const sheet = page.getByRole('dialog', { name: 'Transação', exact: true })
    await expect(sheet.getByText('Padaria Veneza')).toBeVisible()
    await expect(sheet.getByRole('heading', { name: GENERIC })).toBeVisible()
    await snap(page, 'ui10-sheet')
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()

    await search.fill('maria silva')
    await search.press('Enter')
    await pix.click()
    const pixSheet = page.getByRole('dialog', { name: 'Transação', exact: true })
    await expect(pixSheet.getByText('Maria da Silva · CPF 123.456.789-09')).toBeVisible()
    await expect(pixSheet.getByText(/às 14:32/)).toBeVisible()
    // The bank already says it is paid.
    await expect(pixSheet.getByRole('switch', { name: /^(Pago|Recebido)$/ })).toHaveCount(0)
    await snap(page, 'ui10-sheet-pix')

    // The user knows who this CPF is better than the bank.
    await pixSheet.getByRole('button', { name: 'Editar nome' }).click()
    await pixSheet.getByRole('textbox', { name: 'Nome da pessoa' }).fill('Mãe')
    await snap(page, 'pessoa-nome')
    await pixSheet.getByRole('button', { name: 'Salvar nome' }).click()
    await expect(pixSheet.getByText('Mãe · CPF 123.456.789-09')).toBeVisible()

    // A document finds it.
    await page.keyboard.press('Escape')
    await page.goto('/transacoes?q=123.456.789-09')
    await expect(found(/Pix enviado/)).toBeVisible()
    await expect(row).toBeHidden()
  })
})
