import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { monthToDate } from '@/features/ledger/core/month'
import { addDays } from '@/features/ledger/core/payments'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { expectHydrated } from '@e2e/hydration'
import { adminClient } from '@e2e/seed'
import { materializeBankFeed } from '@e2e/sql'
import type { Page } from '@playwright/test'

/**
 * A brand-new user with a synced bank connection (synthetic feed written as
 * the sync would) gives it a space in Configurações → Conexões e contas: its account
 * with movement is linked automatically (the empty one stays folded away),
 * the bank's transactions show in Transações with the logo of the bank,
 * read-only but categorizable; a hand-made account is merged into the bank's.
 * Also archives an account in Configurações → Conexões e contas.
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

  test('auto-links a connection given a space and marks bank entries', async ({ page, user }) => {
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
    const settings = page.getByRole('region', { name: 'Conexões e contas' })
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
    await expect(accountsList).toContainText('Conta')
    await expect(accountsList).toContainText(/Saldo R\$\s1\.000,00/)
    await expect(settings.getByText('2 contas')).toBeVisible()
    await expect(settings.getByRole('button', { name: 'Mostrar (1)' })).toBeVisible()
    await expect(settings.getByText('Reserva')).toHaveCount(0)
    const fits = () =>
      settings.evaluate((el) => {
        const content = el.querySelector('[aria-label="Bancos"]') ?? el
        return content.scrollWidth <= content.clientWidth + 1
      })
    expect(await fits()).toBe(true)
    await snap(page, 'ui4-conexoes-1280')
    await page.setViewportSize({ width: 390, height: 844 })
    // Phones open the settings on their home list; the section is one tap away.
    await page.getByRole('button', { name: 'Conexões e contas' }).click()
    await expect(settings.getByText(BANK, { exact: true })).toBeVisible()
    expect(await fits()).toBe(true)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await snap(page, 'ui4-conexoes-390')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.keyboard.press('Escape')

    await page.goto('/transacoes?q=')
    const row = page.getByRole('region').getByRole('button', { name: /Padaria Feed E2E/ })
    await expect(row.filter({ visible: true })).toBeVisible()
    await snap(page, 'ui4-transacoes')
    // Scoped to the row: the text can also live in a hidden page kept by
    // Cache Components (<Activity>), which made a page-wide locator ambiguous.
    await row.filter({ visible: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Transação', exact: true })
    // Editing it changes its name only: the rest is told, with no field.
    await sheet.getByRole('button', { name: 'Editar', exact: true }).click()
    const editing = page.getByRole('dialog', { name: 'Editar transação' })
    await expect(editing.getByLabel('Descrição')).toHaveValue('Padaria Feed E2E')
    await expect(editing.getByLabel('Valor', { exact: true })).toHaveCount(0)
    await expect(editing.getByLabel('Data', { exact: true })).toHaveCount(0)
    await editing.getByRole('button', { name: 'Cancelar' }).click()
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

    const open = () => row.filter({ visible: true }).first().click()
    await open()

    // "Assinatura" repeats it as well, and the series starts on the transaction.
    const repeats = sheet.getByRole('switch', { name: 'Repete' })
    const subscription = sheet.getByRole('switch', { name: 'Assinatura' })
    await expect(repeats).not.toBeChecked()
    await subscription.click()
    await expect(repeats).toBeChecked()
    await snap(page, 'repeat-1-switches')
    await sheet.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(sheet).toBeHidden()
    const planned = rows(
      await db
        .from('entries')
        .select(
          'account_id, category_id, amount_cents, start_month, repeat_source, subscription, entry_overrides(month, deleted)',
        )
        .eq('user_id', user.id)
        .eq('description', 'Padaria Feed E2E')
        .eq('recurrence', 'monthly'),
    )
    expect(planned).toHaveLength(1)
    const startMonth = planned[0]?.start_month
    expect(planned[0]).toMatchObject({
      category_id: saved?.category_id,
      amount_cents: -4500,
      repeat_source: 'marked',
      subscription: true,
      entry_overrides: [{ month: startMonth, deleted: true }],
    })
    // The month of the transaction itself shows only what the bank says.
    const month = new Date(`${startMonth}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long' })
    await expect(row.nth(1)).toBeVisible()
    await expect(
      page
        .getByRole('region', { name: new RegExp(`de ${month}$`) })
        .getByRole('button', { name: /Padaria Feed E2E/ }),
    ).toHaveCount(1)

    // Turning it off takes the forecasts away.
    await snap(page, 'repeat-2-list')
    await open()
    await expect(subscription).toBeChecked()
    await repeats.click()
    await expect(subscription).not.toBeChecked()
    await sheet.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(sheet).toBeHidden()
    await expect(row).toHaveCount(1)

    // A new entry takes the one account filtered, and asks nothing about payment there.
    const accountId = planned[0]?.account_id ?? ''
    await page.goto(`/transacoes?conta=${accountId}&tipo=income`)
    const start = page.getByRole('button', { name: 'Nova transação', exact: true })
    await expectHydrated(start)
    await start.click()
    const fresh = page.getByRole('dialog', { name: 'Nova transação' })
    await expect(
      fresh.getByLabel('Conta', { exact: true }).getByRole('img', { name: 'Feedbank' }),
    ).toBeVisible()
    await expect(fresh.getByRole('radio', { name: 'Entrada' })).toBeChecked()
    await expect(fresh.getByLabel('Já foi pago')).toHaveCount(0)
    await snap(page, 'paid-1-new-connected')
    await fresh.getByRole('button', { name: 'Cancelar' }).click()

    // The bank's own events and what waits for it have no check to mark.
    await page.goto('/transacoes')
    await expect(page.getByRole('button', { name: /Padaria Feed E2E/ }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /^Marcar como pago: Padaria/ })).toHaveCount(0)
    await snap(page, 'paid-2-calendar')
  })

  test('merges a hand-made account into the bank’s', async ({ page, user }) => {
    const db = adminClient()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const today = isoDayOf(new Date())
    const accountIn = async (bankName: string, name: string) => {
      const bank = created(
        rows(
          await db
            .from('banks')
            .insert({ ...owner, name: bankName })
            .select('id'),
        ),
        'bank',
      )
      const [account] = rows(
        await db
          .from('accounts')
          .insert({ ...owner, bank_id: bank.id, name, type: 'checking' })
          .select('id'),
      )
      return created(account === undefined ? [] : [account], 'account')
    }
    const connected = await accountIn(BANK, 'Conta banco E2E')
    const manual = await accountIn('Arquivo E2E', 'Conta manual E2E')
    rows(
      await db
        .from('bank_feed_items')
        .insert({ ...owner, item_id: ITEM, label: BANK, space_source: 'manual' })
        .select('item_id'),
    )
    const feed = created(
      rows(
        await db
          .from('bank_feed_accounts')
          .insert({
            ...owner,
            source: 'pluggy',
            external_id: 'e2e-merge',
            item_id: ITEM,
            institution: BANK,
            name: `${BANK} Conta`,
            type: 'BANK',
            subtype: 'CHECKING_ACCOUNT',
            balance_cents: 100000,
            account_id: connected.id,
            mapping_source: 'manual',
            synced_at: new Date().toISOString(),
          })
          .select('id'),
      ),
      'feed',
    )
    const day = addDays(today, -1)
    rows(
      await db
        .from('bank_transactions')
        .insert({
          ...owner,
          feed_account_id: feed.id,
          external_id: 'm1',
          amount_cents: -4500,
          description: 'Mercado banco E2E',
          date: day,
          status: 'POSTED',
          synced_at: new Date().toISOString(),
        })
        .select('id'),
    )
    await materializeBankFeed(user.id, user.scope.spaceId, today)
    rows(
      await db
        .from('entries')
        .insert(
          ['Mercado manual E2E', 'Feira manual E2E'].map((description) => ({
            ...owner,
            kind: 'expense' as const,
            description,
            amount_cents: -4500,
            account_id: manual.id,
            start_month: monthToDate(day.slice(0, 7)),
            day: Number(day.slice(8)),
            recurrence: 'none' as const,
          })),
        )
        .select('id'),
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/painel#configuracoes/conexoes')
    const settings = page.getByRole('region', { name: 'Conexões e contas' })
    await settings.getByRole('button', { name: `Opções de ${BANK} · Conta banco E2E` }).click()
    await page.getByRole('menuitem', { name: 'Juntar' }).click()
    const dialog = page.getByRole('dialog', { name: `Juntar em “${BANK} · Conta banco E2E”` })
    await dialog.getByLabel('Conta manual').click()
    await page.getByRole('option', { name: /^Arquivo E2E · Conta manual E2E/ }).click()
    await expect(dialog).toContainText('2 transações vão para')
    await snap(page, 'juntar-1280')
    await dialog.getByRole('button', { name: 'Juntar', exact: true }).click()
    await expect(dialog).toBeHidden()
    // The hand-made account is gone: nothing left to bring.
    await settings.getByRole('button', { name: `Opções de ${BANK} · Conta banco E2E` }).click()
    await expect(page.getByRole('menuitem', { name: 'Renomear' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Juntar' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await snap(page, 'conexoes-1280')

    // The user stops sharing the bank: no alert, and its accounts stay in sight.
    rows(
      await db
        .from('bank_feed_items')
        .update({
          // As Meu Pluggy reports a bank disconnected there.
          item_status: 'LOGIN_ERROR',
          execution_status: 'USER_AUTHORIZATION_EXPIRED',
          error_code: 'USER_AUTHORIZATION_EXPIRED',
          consent_expires_at: '2026-12-01T12:00:00Z',
          consent_until: '2027-11-25T12:00:00Z',
          checked_at: new Date().toISOString(),
        })
        .eq('user_id', user.id)
        .select('item_id'),
    )
    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/conexoes')
    await expect(settings.getByText('Conexão encerrada')).toBeVisible()
    await expect(settings.getByRole('button', { name: /^Conexão:/ })).toHaveCount(0)
    // The balance is still the bank's.
    await expect(settings.getByRole('list', { name: `Contas de ${BANK}` })).toContainText(
      /R\$\s1\.000,00/,
    )
    await expect(settings.getByRole('list', { name: 'Contas de Arquivo E2E' })).toHaveCount(0)
    await snap(page, 'encerradas-1280')

    await page.goto('about:blank')
    await page.goto('/transacoes?modo=programacao&origem=manual')
    const row = (text: string) => page.getByTitle(new RegExp(`^${text}`)).filter({ visible: true })
    await expect(row('Mercado manual E2E')).toBeVisible()
    await expect(row('Mercado banco E2E')).toHaveCount(0)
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
      await page.goto('/transacoes?q=')
      await expect(page.getByText('Gasto Arquivo E2E').first()).toBeVisible()
      await page.goto('/painel')
      // 500,00 opening − 123,45 on the 1st.
      await expect(todayBalance).toContainText(/376,55/)
    }
    await counted()

    // A hash-only change from /painel would not reload the page.
    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/conexoes')
    const settings = page.getByRole('region', { name: 'Conexões e contas' })
    await expect(settings.getByRole('list', { name: 'Contas de Arquivo E2E' })).toBeVisible()
    await snap(page, 'ui3-contas')
    await settings.getByRole('button', { name: 'Opções de Arquivo E2E · Velha E2E' }).click()
    await page.getByRole('menuitem', { name: 'Arquivar' }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('deixam de contar em qualquer lugar')
    await confirm.getByRole('button', { name: 'Arquivar' }).click()
    await expect(settings.getByRole('button', { name: /^Mostrar arquivadas/ })).toBeVisible()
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

    await page.goto('/transacoes?q=')
    await expect(page.getByRole('main').first()).toBeVisible()
    await expect(page.getByText('Gasto Arquivo E2E')).toHaveCount(0)
    await page.goto('/painel')
    await expect(todayBalance).not.toContainText(/376,55/)

    await page.goto('about:blank')
    await page.goto('/painel#configuracoes/conexoes')
    const again = page.getByRole('region', { name: 'Conexões e contas' })
    await again.getByRole('button', { name: /^Mostrar arquivadas/ }).click()
    await again.getByRole('button', { name: 'Desarquivar Velha E2E' }).click()
    await expect(again.getByRole('list', { name: 'Contas de Arquivo E2E' })).toBeVisible()
    await counted()
  })
})
