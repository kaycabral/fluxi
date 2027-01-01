import { rows, type Database } from '@/db'
import { isoDayOf, monthOf, monthTitle } from '@/features/ledger/core/format'
import { addMonths, diffMonths, monthToDate } from '@/features/ledger/core/month'
import type { Scope } from '@/features/spaces/core/space'
import { formatAmountFromCents, parseBRLInput } from '@cbrl/br/money'
import { expect, test } from '@e2e/fixtures'
import { expectHydrated, pageLoadsOf } from '@e2e/hydration'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'

const THIS_MONTH = monthOf(new Date())
const TODAY_DAY = Number(isoDayOf(new Date()).slice(8, 10))
const NEXT_MONTH = addMonths(THIS_MONTH, 1)
const LATER_MONTH = addMonths(THIS_MONTH, 2)
// The timeline starts 3 months before the count start (= this month).
const FIRST_COLUMN = addMonths(THIS_MONTH, -3)

/** The compact cell of `month` in the timeline row whose first cell is `label`. */
function timelineCell(page: Page, label: RegExp, month: string) {
  const row = page.locator('tr', { has: page.locator('td:first-child', { hasText: label }) })
  return row.locator('td').nth(1 + diffMonths(FIRST_COLUMN, month))
}

/** The compact "Saídas" cell of `month` in the timeline table. */
function expensesCell(page: Page, month: string) {
  const row = page.locator('tr', { has: page.locator('td', { hasText: /^Saídas$/ }) })
  return row.locator('td').nth(1 + diffMonths(FIRST_COLUMN, month))
}

type EntryInsert = Database['public']['Tables']['entries']['Insert']

/** Inserts an entry of `scope` with the secret key (a fixture, not the app's write path). */
async function insertEntry(
  scope: Scope,
  entry: Omit<EntryInsert, 'user_id' | 'space_id'>,
): Promise<void> {
  rows(
    await adminClient()
      .from('entries')
      .insert({ ...entry, user_id: scope.userId, space_id: scope.spaceId })
      .select('id'),
  )
}

/** A bank of `scope` named `name` with one account; returns the account id. */
async function insertAccount(
  scope: Scope,
  bankName: string,
  account: { name: string; type: 'checking' | 'benefit'; openingBalanceCents: number },
): Promise<string> {
  const db = adminClient()
  const owner = { user_id: scope.userId, space_id: scope.spaceId }
  const [bank] = rows(
    await db
      .from('banks')
      .insert({ ...owner, name: bankName })
      .select('id'),
  )
  if (bank === undefined) throw new Error('bank not created')
  const [created] = rows(
    await db
      .from('accounts')
      .insert({
        ...owner,
        bank_id: bank.id,
        name: account.name,
        type: account.type,
        opening_balance_cents: account.openingBalanceCents,
      })
      .select('id'),
  )
  if (created === undefined) throw new Error('created not created')
  return created.id
}

/** A benefit account (R$ 300 opening) at its own bank with a monthly R$ 800 credit. */
async function seedBenefit(scope: Scope) {
  const benefit = await insertAccount(scope, 'Vale E2E', {
    name: 'VA E2E',
    type: 'benefit',
    openingBalanceCents: 30000,
  })
  await insertEntry(scope, {
    kind: 'income',
    description: 'Crédito VA E2E',
    amount_cents: 80000,
    account_id: benefit,
    start_month: monthToDate(THIS_MONTH),
    day: 1,
    recurrence: 'monthly',
  })
}

test.describe('ledger critical flow', () => {
  test.use({ authAsUser: true })

  let accountId = ''

  test.beforeEach(async ({ user }) => {
    accountId = await insertAccount(user.scope, 'Banco E2E', {
      name: 'Conta E2E',
      type: 'checking',
      openingBalanceCents: 500000,
    })
  })

  test('benefit accounts count like any other account', async ({ page, user }) => {
    await seedBenefit(user.scope)

    await page.goto('/linha-do-tempo')
    await expect(page.getByRole('heading', { level: 1, name: 'Linha do tempo' })).toBeVisible()
    // R$ 5.000 checking + R$ 300 benefit opening + the R$ 800 credit.
    await expect(timelineCell(page, /^Saldo total$/, THIS_MONTH)).toHaveText('6.100,00')
    await expect(timelineCell(page, /^Entradas$/, THIS_MONTH)).toHaveText('800,00')

    await page.goto('/contas')
    await expect(page.getByText(/R\$ 6.100/).first()).toBeVisible()
  })

  test('create a monthly expense, then split it from next month on', async ({ page }) => {
    await page.goto('/linha-do-tempo')
    await expect(page.getByRole('heading', { level: 1, name: 'Linha do tempo' })).toBeVisible()

    // Create a monthly expense through the N shortcut.
    // The page streams in before it hydrates: the shortcut listens once it has.
    await expectHydrated(page.getByRole('heading', { level: 1, name: 'Linha do tempo' }))
    await page.keyboard.press('n')
    const sheet = page.getByRole('dialog', { name: 'Nova transação' })
    await expect(sheet).toBeVisible()
    await sheet.getByLabel('Valor').fill('10000')
    await sheet.getByLabel('Descrição').fill('Aluguel E2E')
    await sheet
      .getByLabel('Data', { exact: true })
      .fill(`10/${THIS_MONTH.slice(5, 7)}/${THIS_MONTH.slice(0, 4)}`)
    await sheet.getByRole('switch', { name: 'Repete' }).click()
    await expect(sheet.getByText(/^Mensal no dia 10/)).toBeVisible()
    await sheet.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(sheet).toBeHidden()

    // It shows in the timeline totals and in this month's day by day.
    await expect(expensesCell(page, THIS_MONTH)).toHaveText('-100,00')
    await expect(expensesCell(page, LATER_MONTH)).toHaveText('-100,00')
    await expect(
      page.getByRole('heading', { name: `${monthTitle(THIS_MONTH)} dia a dia` }),
    ).toBeVisible()
    const thisMonthRow = page.getByRole('listitem').filter({ hasText: 'Aluguel E2E' })
    await expect(thisMonthRow).toContainText('-R$ 100')

    // Edit next month's occurrence with "Este e os próximos".
    await page.getByRole('button', { name: monthTitle(NEXT_MONTH), exact: true }).click()
    await expect(
      page.getByRole('heading', { name: `${monthTitle(NEXT_MONTH)} dia a dia` }),
    ).toBeVisible()
    await page.getByRole('button', { name: /Aluguel E2E/ }).click()
    await page
      .getByRole('dialog', { name: 'Transação', exact: true })
      .getByRole('button', { name: 'Editar', exact: true })
      .click()
    const edit = page.getByRole('dialog', { name: 'Editar transação' })
    await expect(edit.getByLabel('Valor')).toHaveValue('100,00')
    await edit.getByLabel('Valor').fill('15000')
    await edit.getByRole('button', { name: 'Salvar', exact: true }).click()

    const scope = page.getByRole('dialog', { name: 'Aplicar a mudança em…' })
    await expect(scope).toContainText('Aluguel E2E')
    await scope.getByRole('radio', { name: /Este e os próximos/ }).click()
    await scope.getByRole('button', { name: 'Aplicar' }).click()
    await expect(edit).toBeHidden()

    // The split: this month keeps 100, next month on is 150.
    await expect(expensesCell(page, THIS_MONTH)).toHaveText('-100,00')
    await expect(expensesCell(page, NEXT_MONTH)).toHaveText('-150,00')
    await expect(expensesCell(page, LATER_MONTH)).toHaveText('-150,00')
    await expect(page.getByRole('listitem').filter({ hasText: 'Aluguel E2E' })).toContainText(
      '-R$ 150',
    )
  })

  test('quick add on a calendar day, then pay it from its popup and see it in the week', async ({
    page,
    user,
  }) => {
    // A new entry starts on the most used account: earlier tests used another one.
    for (const day of [1, 2, 3, 4]) {
      await insertEntry(user.scope, {
        kind: 'expense',
        description: `Conta usual ${day}`,
        amount_cents: -100,
        account_id: accountId,
        start_month: monthToDate(addMonths(THIS_MONTH, -1)),
        day,
        recurrence: 'none',
      })
    }
    await page.goto('/transacoes?modo=mes')
    const create = page.locator('button[aria-current="date"]')
    const day = page.getByRole('group').filter({ has: create })
    // The end-of-day balance: the first money-only text of the day (before the chips' amounts).
    const balance = day.getByText(/^-?\d{1,3}(\.\d{3})*,\d{2}$/).first()
    const before = parseBRLInput((await balance.textContent()) ?? '')
    // By the day's corner: on a full day (the 1st) its chips cover the middle.
    await create.click({ position: { x: 6, y: 6 } })
    const form = page.getByRole('form', { name: 'Criar transação' })
    await expect(form.getByLabel('Descrição')).toBeFocused()
    await form.getByLabel('Descrição').fill('Padaria E2E')
    await form.getByLabel('Valor').fill('42,90')
    await form.getByLabel('Valor').press('Enter')
    await expect(form).toBeHidden()

    // The entry lands on that day and lowers the day's end balance by 42,90.
    const chip = day.getByRole('button', { name: /Padaria E2E -?[+]?42,90/ })
    await expect(chip).toBeVisible()
    await expect(balance).toHaveText(formatAmountFromCents((before ?? 0) - 4290))

    // It opens to be read, with "Pago" at hand.
    // By key: on the last days of the month the "Desfazer" toast covers the chip.
    await chip.press('Enter')
    const details = page.getByRole('dialog', { name: 'Transação', exact: true })
    await expect(details).toContainText('-R$ 42,90')
    await expect(details).toContainText('Banco E2E · Conta E2E')
    await details.getByRole('switch', { name: 'Pago' }).click()
    await expect(details.getByRole('switch', { name: 'Pago' })).toBeChecked()
    await details.getByRole('button', { name: 'Fechar' }).first().click()
    await expect(chip).toHaveClass(/opacity-50/)

    // The week view (W) shows it too; "Nova transação" opens the full sheet.
    await page.keyboard.press('w')
    await expect(page.getByRole('button', { name: 'Visualização: Semana' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Padaria E2E -?[+]?42,90/ })).toBeVisible()
    await page.getByRole('button', { name: 'Nova transação', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Nova transação' })).toBeVisible()
  })

  test('the calendar moves between dates and views without asking the server', async ({
    page,
    user,
  }) => {
    await insertEntry(user.scope, {
      kind: 'expense',
      description: 'Navegar E2E',
      amount_cents: -3300,
      account_id: accountId,
      start_month: monthToDate(NEXT_MONTH),
      day: 10,
      recurrence: 'none',
    })
    await page.goto('/transacoes?modo=mes')
    const loads = await pageLoadsOf(page, '/transacoes')
    const next = page.getByRole('link', { name: 'Próximo' })
    await expectHydrated(next)

    const chip = page.getByRole('button', { name: /Navegar E2E -?[+]?33,00/ })
    await next.click()
    await expect(page).toHaveURL(new RegExp(`data=${NEXT_MONTH}-01`))
    await expect(chip).toBeVisible()
    for (const view of ['y', 'w', 'a', 'm']) await page.keyboard.press(view)
    await page.getByRole('link', { name: 'Hoje' }).click()
    await expect(page.locator('button[aria-current="date"]')).toBeVisible()
    await page.goBack()
    await expect(chip).toBeVisible()
    expect(loads).toEqual([])

    // A write after moving refreshes the page the calendar is on now.
    await chip.click()
    const details = page.getByRole('dialog', { name: 'Transação', exact: true })
    // The switch turns before the answer: reload only what is written.
    const written = page.waitForResponse((r) => r.request().method() === 'POST' && r.ok())
    await details.getByRole('switch', { name: 'Pago' }).click()
    await (await written).finished()
    await expect(details.getByRole('switch', { name: 'Pago' })).toBeChecked()
    await expect(page).toHaveURL(new RegExp(`data=${NEXT_MONTH}-01`))

    // The last view is remembered, and a reload opens on the same date.
    await page.reload()
    await expect(chip).toHaveClass(/opacity-50/)
  })

  test('mark a bill paid in A pagar, then see it paid in the day by day', async ({
    page,
    user,
  }) => {
    // A one-off bill due today: unpaid, in "Próximos 7 dias".
    await insertEntry(user.scope, {
      kind: 'expense',
      description: 'Conta de luz E2E',
      amount_cents: -23000,
      account_id: accountId,
      budget_group: 'essential',
      start_month: monthToDate(THIS_MONTH),
      day: TODAY_DAY,
      recurrence: 'none',
    })

    await page.goto('/a-pagar')
    await expect(page.getByRole('heading', { level: 1, name: 'A pagar' })).toBeVisible()
    const soon = page.getByRole('list', { name: /Próximos 7 dias/ })
    const bill = (list: typeof soon) =>
      list.getByRole('listitem').filter({ hasText: 'Conta de luz E2E' })
    await expect(bill(soon)).toContainText('R$ 230')
    await soon.getByRole('button', { name: 'Marcar como pago: Conta de luz E2E' }).click()

    // It leaves the list (other tests of this worker's user may still have bills due)…
    await expect(bill(page.getByRole('list', { name: /Próximos 7 dias/ }))).toHaveCount(0)
    // …and shows as paid among this month's paid items.
    await page.getByLabel('Mostrar também os pagos deste mês').click()
    await expect(bill(page.getByRole('list', { name: /Pagos neste mês/ }))).toBeVisible()

    // The day by day shows it checked.
    await page.goto('/linha-do-tempo')
    await expect(
      page.getByRole('heading', { name: `${monthTitle(THIS_MONTH)} dia a dia` }),
    ).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Pago: Conta de luz E2E' })).toBeChecked()
  })

  test('what the calendar opens stays on screen when their anchor is as wide as the screen', async ({
    page,
    user,
  }) => {
    await insertEntry(user.scope, {
      kind: 'expense',
      description: 'Popup E2E',
      amount_cents: -1990,
      account_id: accountId,
      start_month: monthToDate(THIS_MONTH),
      day: TODAY_DAY,
      recurrence: 'none',
    })
    const details = page.getByRole('dialog', { name: 'Transação', exact: true })
    const quickAdd = page.getByRole('form', { name: 'Criar transação' })

    // Day view: one column, the whole width.
    await page.goto('/transacoes?modo=dia')
    await page.getByRole('button', { name: /Popup E2E/ }).click()
    await expect.poll(() => isOnScreen(page, details)).toBe(true)
    await page.keyboard.press('Escape')
    await page
      .getByRole('button', { name: /^Criar transação em/ })
      .click({ position: { x: 40, y: 120 } })
    await expect.poll(() => isOnScreen(page, quickAdd)).toBe(true)
    await page.keyboard.press('Escape')

    // Schedule: one row per entry, the whole width.
    await page.goto('/transacoes?modo=programacao')
    const row = page.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Popup E2E/ })
    await expectHydrated(row)
    await row.click()
    await expect.poll(() => isOnScreen(page, details)).toBe(true)
    await page.keyboard.press('Escape')

    // A phone lists the day under the month: the sheet is as wide as the screen.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/transacoes?modo=mes')
    await expect(page.locator('[data-phone-day][aria-current="date"]')).toBeVisible()
    await page.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Popup E2E/ }).click()
    await expect.poll(() => isOnScreen(page, details)).toBe(true)
  })

  test('undo a delete from its toast, and a payment with Z', async ({ page, user }) => {
    await insertEntry(user.scope, {
      kind: 'expense',
      description: 'Desfazer E2E',
      amount_cents: -4500,
      account_id: accountId,
      budget_group: 'essential',
      start_month: monthToDate(THIS_MONTH),
      day: TODAY_DAY,
      recurrence: 'none',
    })
    await page.goto('/transacoes?modo=dia')
    const chip = page.getByRole('button', { name: /Desfazer E2E/ })
    const details = page.getByRole('dialog', { name: 'Transação', exact: true })

    // Deleted from its sheet: gone, with "Desfazer" in the toast bringing it back.
    await chip.click()
    await details.getByRole('button', { name: 'Excluir', exact: true }).click()
    await expect(chip).toHaveCount(0)
    await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
    await expect(page.getByText('Ação desfeita.')).toBeVisible()
    await expect(chip).toBeVisible()

    // Marked paid, then Z (Google Calendar's undo) unmarks it.
    await chip.click()
    await details.getByRole('switch', { name: 'Pago' }).click()
    await expect(details.getByRole('switch', { name: 'Pago' })).toBeChecked()
    await details.getByRole('button', { name: 'Fechar' }).first().click()
    await expect(chip).toHaveClass(/opacity-50/)
    await page.keyboard.press('z')
    await expect(chip).not.toHaveClass(/opacity-50/)
  })
})

/** The whole of `popup` is inside the viewport (none of it cut by a screen edge). */
async function isOnScreen(page: Page, popup: ReturnType<Page['locator']>) {
  const box = await popup.boundingBox()
  const viewport = page.viewportSize()
  if (box === null || viewport === null) return false
  return box.x >= 0 && box.x + box.width <= viewport.width
}
