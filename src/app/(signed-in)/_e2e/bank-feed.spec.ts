import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { monthToDate } from '@/features/ledger/core/month'
import { addDays } from '@/features/ledger/core/payments'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import { materializeBankFeed } from '@e2e/sql'
import type { Page } from '@playwright/test'

/**
 * A brand-new user with a synced bank connection (synthetic feed written as
 * the sync would) gives it a space in Configurações → Conexões: its account
 * with movement is linked automatically (the empty one stays folded away),
 * the bank's transactions show in Transações with the "Vem do banco" mark,
 * read-only but categorizable; "Não vincular" is respected by the next sync.
 * Also archives an account in Configurações → Contas.
 * `E2E_SCREENSHOTS=<dir>` saves the screens for review.
 */

const ITEM = 'e2e-item'
/** Synthetic institution: the connection is named after its accounts ("Feedbank"). */
const BANK = 'Feedbank'
const shots = process.env.E2E_SCREENSHOTS ?? null

/** Saves the screen for review when `E2E_SCREENSHOTS` names a folder. */
async function snap(page: Page, name: string): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/${name}.png` })
}

function created<T>(rows: readonly T[], what: string): T {
  const [row] = rows
  if (row === undefined) throw new Error(`${what} not created`)
  return row
}

test.describe('bank feed in the ledger', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    await cleanBankFeed(user.id, [BANK, 'Arquivo E2E'])
  })

  test('auto-links a connection given a space, marks bank entries and respects "Não vincular"', async ({
    page,
    user,
  }) => {
    const db = adminClient()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const today = isoDayOf(new Date())
    rows(
      await db
        .from('bank_feed_items')
        .insert({
          user_id: user.id,
          item_id: ITEM,
          space_id: null,
          label: 'MeuPluggy',
          // As the sync records it: updated a minute ago.
          item_status: 'UPDATED',
          execution_status: 'SUCCESS',
          institution_health: 'ONLINE',
          last_updated_at: new Date(Date.now() - 60_000).toISOString(),
          checked_at: new Date().toISOString(),
        })
        .select('item_id'),
    )
    const feeds = rows(
      await db
        .from('bank_feed_accounts')
        .insert(
          [
            { external_id: 'e2e-acc', name: `${BANK} Conta`, balance_cents: 100000 },
            { external_id: 'e2e-empty', name: `${BANK} Reserva`, balance_cents: 0 },
          ].map((f) => ({
            ...f,
            ...owner,
            source: 'pluggy',
            item_id: ITEM,
            institution: 'MeuPluggy',
            type: 'BANK',
            subtype: 'CHECKING_ACCOUNT',
            synced_at: new Date().toISOString(),
          })),
        )
        .select('id'),
    )
    const feed = created(feeds, 'feed')
    rows(
      await db
        .from('bank_transactions')
        .insert(
          [
            { external_id: 't1', amount_cents: -4500, description: 'Padaria Feed E2E' },
            { external_id: 't2', amount_cents: 20000, description: 'Pix recebido Feed E2E' },
          ].map((t) => ({
            ...t,
            ...owner,
            feed_account_id: feed.id,
            date: addDays(today, -2),
            status: 'POSTED',
            synced_at: new Date().toISOString(),
          })),
        )
        .select('id'),
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/painel#configuracoes/conexoes')
    const settings = page.getByRole('region', { name: 'Conexões' })
    await expect(settings.getByText(BANK, { exact: true })).toBeVisible()
    await expect(settings).not.toContainText('MeuPluggy')
    await expect(
      settings.getByRole('button', { name: /^Conexão: Atualizada (hoje|ontem) às \d{2}:\d{2}$/ }),
    ).toBeVisible()
    await settings.getByRole('combobox', { name: `Espaço de ${BANK}` }).click()
    await page.getByRole('option', { name: /Pessoal/ }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Mover' }).click()

    // Linked automatically to a new "Feedbank · Conta"; the empty one is folded.
    const accountsList = settings.getByRole('list', { name: `Contas de ${BANK}` })
    await expect(accountsList).toContainText(`→ ${BANK} · Conta`)
    await expect(accountsList).toContainText(/Saldo R\$\s1\.000,00/)
    await expect(settings.getByText('2 contas')).toBeVisible()
    await expect(settings.getByRole('button', { name: '+1 conta sem movimento' })).toBeVisible()
    await expect(settings.getByText('Reserva')).toHaveCount(0)
    const fits = () =>
      settings.evaluate((el) => {
        const content = el.querySelector('[aria-label="Conexões"]') ?? el
        return content.scrollWidth <= content.clientWidth + 1
      })
    expect(await fits()).toBe(true)
    await snap(page, 'ui4-conexoes-1280')
    await page.setViewportSize({ width: 390, height: 844 })
    // Phones open the settings on their home list; the section is one tap away.
    await page.getByRole('button', { name: 'Conexões' }).click()
    await expect(settings.getByText(BANK, { exact: true })).toBeVisible()
    expect(await fits()).toBe(true)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await snap(page, 'ui4-conexoes-390')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.keyboard.press('Escape')

    await page.goto('/transacoes')
    const row = page.getByRole('listitem').filter({ hasText: 'Padaria Feed E2E', visible: true })
    await expect(row.getByRole('img', { name: 'Vem do banco' })).toBeVisible()
    await snap(page, 'ui4-transacoes')
    // Scoped to the row: the text can also live in a hidden page kept by
    // Cache Components (<Activity>), which made a page-wide locator ambiguous.
    await row.getByRole('button', { name: 'Padaria Feed E2E', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Editar transação' })
    await expect(
      sheet.getByText('Vem do banco: valor, data e conta não podem ser alterados.'),
    ).toBeVisible()
    await expect(sheet.getByLabel('Valor', { exact: true })).toBeDisabled()
    await expect(sheet.getByLabel('Data', { exact: true })).toBeDisabled()
    await expect(sheet.getByRole('button', { name: 'Excluir' })).toHaveCount(0)
    await sheet.getByLabel('Categoria').click()
    await page
      .getByRole('option', { name: /Padaria/ })
      .first()
      .click()
    await sheet.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(sheet).toBeHidden()

    const [saved] = rows(
      await db
        .from('entries')
        .select('category_id, amount_cents')
        .eq('user_id', user.id)
        .eq('description', 'Padaria Feed E2E'),
    )
    expect(saved?.category_id).not.toBeNull()
    expect(saved?.amount_cents).toBe(-4500)

    // "Não vincular" by hand: the bank entries go, and the next sync keeps it so.
    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/conexoes')
    const again = page.getByRole('region', { name: 'Conexões' })
    const label = `${BANK} · Conta`
    await again.getByRole('button', { name: `Trocar conta de ${label}` }).click()
    await again.getByRole('combobox', { name: `Conta no Fluxi de ${label}` }).click()
    await page.getByRole('option', { name: 'Não vincular' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Desvincular' }).click()
    await expect(again.getByText('Não vinculada: não aparece no Fluxi')).toBeVisible()
    await materializeBankFeed(user.id, user.scope.spaceId, today)
    const [kept] = rows(
      await db
        .from('bank_feed_accounts')
        .select('account_id, mapping_source')
        .eq('user_id', user.id)
        .eq('id', feed.id),
    )
    expect(kept).toEqual({ account_id: null, mapping_source: 'manual' })
    await page.goto('/transacoes')
    await expect(page.getByRole('main').first()).toBeVisible()
    await expect(page.getByText('Padaria Feed E2E')).toHaveCount(0)
  })

  test('archives an account: it and its entries stop counting until unarchived', async ({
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
          .insert({ ...owner, name: 'Arquivo E2E' })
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
            name: 'Velha E2E',
            type: 'checking',
            opening_balance_cents: 50000,
          })
          .select('id'),
      ),
      'account',
    )
    rows(
      await db
        .from('entries')
        .insert({
          ...owner,
          kind: 'expense',
          description: 'Gasto Arquivo E2E',
          amount_cents: -12345,
          account_id: account.id,
          start_month: monthToDate(today.slice(0, 7)),
          day: 1,
          recurrence: 'none',
        })
        .select('id'),
    )
    const todayBalance = page
      .getByRole('region', { name: 'Resumo' })
      .locator('[data-slot="stat-card"]', { hasText: 'Saldo hoje' })
    const counted = async () => {
      await page.goto('/transacoes')
      await expect(page.getByText('Gasto Arquivo E2E').first()).toBeVisible()
      await page.goto('/painel')
      // 500,00 opening − 123,45 on the 1st.
      await expect(todayBalance).toContainText(/376,55/)
    }
    await counted()

    // A hash-only change from /painel would not reload the page.
    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/contas')
    const settings = page.getByRole('region', { name: 'Contas bancárias' })
    await expect(settings.getByRole('list', { name: 'Arquivo E2E' })).toBeVisible()
    await snap(page, 'ui3-contas')
    await settings.getByRole('button', { name: 'Arquivar Velha E2E' }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('deixam de contar em qualquer lugar')
    await confirm.getByRole('button', { name: 'Arquivar' }).click()
    await expect(settings.getByRole('button', { name: /^Mostrar \(/ })).toBeVisible()
    await expect
      .poll(async () => {
        const [row] = rows(
          await db
            .from('accounts')
            .select('archived_at')
            .eq('user_id', user.id)
            .eq('id', account.id),
        )
        return row?.archived_at !== null
      })
      .toBe(true)

    await page.goto('/transacoes')
    await expect(page.getByRole('main').first()).toBeVisible()
    await expect(page.getByText('Gasto Arquivo E2E')).toHaveCount(0)
    await page.goto('/painel')
    await expect(todayBalance).not.toContainText(/376,55/)

    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/contas')
    const again = page.getByRole('region', { name: 'Contas bancárias' })
    await again.getByRole('button', { name: /^Mostrar \(/ }).click()
    await again.getByRole('button', { name: 'Desarquivar Velha E2E' }).click()
    await expect(again.getByRole('list', { name: 'Arquivo E2E' })).toBeVisible()
    await counted()
  })
})
