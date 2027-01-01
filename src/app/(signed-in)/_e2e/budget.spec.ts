import { rows } from '@/db'
import { monthOf, monthTitle } from '@/features/ledger/core/format'
import { addMonths } from '@/features/ledger/core/month'
import { expect, test } from '@e2e/fixtures'
import { expectHydrated, pageLoadsOf } from '@e2e/hydration'
import { adminClient } from '@e2e/seed'

const THIS_MONTH = monthOf(new Date())

test.describe('dashboard and budget', () => {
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
    rows(
      await db
        .from('accounts')
        .insert({
          ...owner,
          bank_id: bank.id,
          name: 'Conta E2E',
          type: 'checking',
          opening_balance_cents: 500000,
        })
        .select('id'),
    )
  })

  // The E2E user lives for the whole worker: leave no accounts behind for the
  // specs that run after this one (their balances would be off).
  test.afterEach(async ({ user }) => {
    const db = adminClient()
    rows(await db.from('accounts').delete().eq('user_id', user.id).select('id'))
    rows(await db.from('banks').delete().eq('user_id', user.id).select('id'))
  })

  test('the bills tabs never hide the active tab on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/painel')
    const list = page.getByRole('tablist')
    // At 390px the tabs overflow: the hidden end fades.
    await expect(list).toHaveAttribute('data-fade-end', 'true')
    const last = list.getByRole('tab', { name: /Próximo mês/ })
    await last.click()
    await expect(last).toHaveAttribute('aria-selected', 'true')
    // Fully inside the strip once the scroll settles.
    await expect
      .poll(async () =>
        list.evaluate((el) => {
          const tab = el.querySelector('[data-state="active"]')
          if (tab === null) return false
          const outer = el.getBoundingClientRect()
          const inner = tab.getBoundingClientRect()
          return inner.left >= outer.left - 1 && inner.right <= outer.right + 1
        }),
      )
      .toBe(true)
    // Aligned to the end: nothing left to the right, the start fades instead.
    await expect(list).toHaveAttribute('data-fade-start', 'true')
    await expect(list).not.toHaveAttribute('data-fade-end')
  })

  test('the dashboard sums up the money and links to the budget', async ({ page }) => {
    await page.goto('/painel')
    await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Resumo' })).toContainText('R$ 5.000,00')
    await expect(page.getByRole('heading', { name: 'Contas', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Orçamento', exact: true })).toBeVisible()
    // The banks behind today's balance, each with its balance on hover.
    const banksOfBalance = page.getByRole('button', { name: 'Saldo por banco: Banco E2E' })
    await expect(async () => {
      await banksOfBalance.hover()
      await expect(page.getByRole('list', { name: 'Saldo por banco' }).first()).toContainText(
        /Banco E2E.*R\$ 5\.000,00/,
        { timeout: 1000 },
      )
    }).toPass()
    await page
      .getByRole('link', { name: /Orçamento/ })
      .first()
      .click()
    await expect(page).toHaveURL(/\/orcamento$/)
  })

  test('creates a budget group, a new budget version and walks the traffic light', async ({
    page,
  }) => {
    await page.goto('/orcamento')
    await expect(page.getByRole('heading', { level: 1, name: 'Orçamento' })).toBeVisible()

    // The first click may land before hydration: retry until the field opens.
    const name = page.getByLabel('Nome do novo grupo')
    await expect(async () => {
      await page.getByRole('button', { name: 'Novo grupo' }).click()
      await expect(name).toBeVisible({ timeout: 1000 })
    }).toPass()
    await name.fill('Viagens E2E')
    await page.getByLabel('Nome do novo grupo').press('Enter')
    await expect(page.getByRole('slider', { name: 'Viagens E2E' })).toBeVisible()

    const next = addMonths(THIS_MONTH, 1)
    await page.getByRole('button', { name: 'Versões do orçamento' }).click()
    await page.getByRole('menuitem', { name: /Nova versão/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Criar versão' }).click()
    await expect(page.getByRole('combobox', { name: 'Versão do orçamento' })).toContainText(
      `${monthTitle(next)} em diante`,
    )

    // Adaptive window: as many months as fit the full-width card (more than the
    // minimum at the E2E viewport), opening on the current month.
    const light = page.getByRole('table')
    const firstMonth = light.getByRole('columnheader').nth(1)
    await expect(async () => {
      expect(await light.getByRole('columnheader').count()).toBeGreaterThan(4)
    }).toPass()
    await expect(firstMonth).toHaveText(monthTitle(THIS_MONTH))
    await page.getByRole('button', { name: 'Mês anterior' }).click()
    await expect(firstMonth).toHaveText(monthTitle(addMonths(THIS_MONTH, -1)))
    await page.getByRole('button', { name: 'Hoje' }).click()
    await expect(firstMonth).toHaveText(monthTitle(THIS_MONTH))
  })

  test('the dashboard filters by bank without asking the server, and a reload keeps it', async ({
    page,
    user,
  }) => {
    // Every bank chosen is no filter: it takes two to narrow anything.
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    const [other] = rows(
      await adminClient()
        .from('banks')
        .insert({ ...owner, name: 'Outro banco E2E' })
        .select('id'),
    )
    // The filter only offers banks with an active account.
    rows(
      await adminClient()
        .from('accounts')
        .insert({ ...owner, bank_id: other?.id ?? '', name: 'Conta', type: 'checking' })
        .select('id'),
    )
    await page.goto('/painel')
    const loads = await pageLoadsOf(page, '/painel')
    const filters = page.getByRole('button', { name: /^Filtros/ })
    await expectHydrated(filters)
    await filters.click()
    await page.getByRole('menuitem', { name: /^Banco/ }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Outro banco E2E' }).click()
    await expect(page.getByText('Saldo das contas filtradas no fim de cada mês.')).toBeVisible()
    await expect(page).toHaveURL(/\/painel\?banco=/)
    expect(loads).toEqual([])
    await page.reload()
    await expect(page).toHaveURL(/\/painel\?banco=/)
    await expect(page.getByRole('button', { name: 'Filtros (1)' })).toBeVisible()

    // Another screen keeps its own filters; coming back by the menu finds these again.
    const active = page.getByRole('button', { name: 'Filtros (1)' }).filter({ visible: true })
    const menu = (name: string) =>
      page.getByRole('link', { name, exact: true }).filter({ visible: true }).first()
    await menu('Transações').click()
    await expect(page).toHaveURL(/\/transacoes$/)
    await expect(page.getByRole('link', { name: 'Próximo' })).toBeVisible()
    await expect(active).toHaveCount(0)
    await menu('Painel').click()
    await expect(page).toHaveURL(/\/painel\?banco=/)
    await expect(active).toBeVisible()
    // The menu again, already there.
    await menu('Painel').click()
    await expect(active).toBeVisible()
    // Opening the app again, and staying clear once cleared.
    await page.goto('about:blank')
    await page.goto('/painel')
    await expect(page).toHaveURL(/\/painel\?banco=/)
    await expectHydrated(active)
    await active.click()
    await page.getByRole('menuitem', { name: 'Limpar filtros' }).click()
    await expect(page).toHaveURL(/\/painel$/)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Filtros', exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/painel$/)
  })

  test('the dashboard opens filtered by account, not on the calendar', async ({ page }) => {
    await page.goto('/painel?conta=qualquer')
    await expect(page).toHaveURL(/\/painel\?conta=qualquer$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible()
  })

  test('old calendar links on /painel still open the calendar', async ({ page }) => {
    await page.goto(`/painel?modo=mes&data=${THIS_MONTH}-01`)
    await expect(page).toHaveURL(/\/transacoes\?modo=mes/)
  })
})
