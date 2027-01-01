import type { Scope } from '@/features/ledger/adapters/scope-filter'
import { isoDayOf } from '@/features/ledger/core/format'
import { addMonths, monthToDate } from '@/features/ledger/core/month'
import { cleanBankFeed } from '@e2e/bank-feed'
import { expect, test } from '@e2e/fixtures'
import { expectHydrated } from '@e2e/hydration'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

const shots = process.env.E2E_SCREENSHOTS ?? null

/** Saves the screen for review when `E2E_SCREENSHOTS` names a folder. */
async function snap(page: Page, name: string): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/${name}.png` })
}

const DETECTED = 'Streaming E2E'
const TYPED = 'Condomínio E2E'
const OVER = 'Internet antiga E2E'

const BANK = 'Banco Assinaturas E2E'

/** Two monthly expenses from next month on (a subscription the sync found, a bill) and a subscription that is over. */
async function seedSeries(scope: Scope): Promise<void> {
  const db = adminClient()
  const owner = { user_id: scope.userId, space_id: scope.spaceId }
  const bankId = randomUUID()
  const accountId = randomUUID()
  await db
    .from('banks')
    .insert({ ...owner, id: bankId, name: BANK })
    .throwOnError()
  await db
    .from('accounts')
    .insert({ ...owner, id: accountId, bank_id: bankId, name: 'Conta', type: 'checking' })
    .throwOnError()
  const entry = {
    ...owner,
    account_id: accountId,
    kind: 'expense' as const,
    recurrence: 'monthly' as const,
    start_month: monthToDate(addMonths(isoDayOf(new Date()).slice(0, 7), 1)),
    day: 10,
  }
  await db
    .from('entries')
    .insert([
      {
        ...entry,
        id: randomUUID(),
        description: DETECTED,
        amount_cents: -3990,
        repeat_source: 'detected',
        subscription: true,
      },
      { ...entry, id: randomUUID(), description: TYPED, amount_cents: -50000, repeat_source: null },
      {
        ...entry,
        id: randomUUID(),
        description: OVER,
        amount_cents: -20000,
        start_month: '2026-02-01',
        end_month: '2026-06-01',
        repeat_source: 'marked',
        subscription: true,
      },
    ])
    .throwOnError()
}

test.describe('subscriptions', () => {
  test.use({ authAsUser: true })

  test.afterEach(({ user }) => cleanBankFeed(user.id, [BANK]))

  test('only subscriptions, the ones that are over apart, and making one', async ({
    page,
    user,
  }) => {
    await seedSeries(user.scope)
    // The screen used to be "Recorrências".
    await page.goto('/recorrencias')
    await expect(page).toHaveURL(/\/assinaturas$/)
    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name })
    await expect(row(DETECTED)).toContainText('Detectada')
    await expect(row(OVER)).toContainText('De fev/26 a jun/26')
    await expect(row(TYPED)).toHaveCount(0)
    await snap(page, 'subscriptions-1-list')
    await page.setViewportSize({ width: 390, height: 844 })
    await snap(page, 'subscriptions-2-phone')
    await page.setViewportSize({ width: 1280, height: 720 })

    const create = page.getByRole('button', { name: 'Nova assinatura' }).first()
    await expectHydrated(create)
    await row(DETECTED).getByRole('button').first().click()
    const sheet = page.getByRole('dialog', { name: 'Transação', exact: true })
    await expect(sheet.getByText(/detectada pelo Fluxi$/)).toBeVisible()
    const subscription = sheet.getByRole('switch', { name: 'Assinatura' })
    await expect(subscription).toBeChecked()
    await snap(page, 'subscriptions-3-sheet')
    await subscription.click()
    await sheet.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(sheet).toBeHidden()
    await expect(row(DETECTED)).toHaveCount(0)

    await create.click()
    const fresh = page.getByRole('dialog', { name: 'Nova transação' })
    await expect(fresh.getByRole('switch', { name: 'Assinatura' })).toBeChecked()
    await snap(page, 'subscriptions-4-new')

    // The rarer repetitions are one menu away, and the switch says which one is on.
    await fresh.getByRole('button', { name: 'Alterar' }).click()
    await snap(page, 'subscriptions-5-menu')
    await page.getByRole('menuitem', { name: /^Anual em/ }).click()
    await expect(fresh.getByRole('switch', { name: 'Repete' })).toBeChecked()
    await fresh.getByRole('switch', { name: 'Repete' }).click()
    await expect(fresh.getByRole('switch', { name: 'Assinatura' })).not.toBeChecked()
    await page.setViewportSize({ width: 390, height: 844 })
    await fresh.getByRole('button', { name: 'Outra repetição…' }).click()
    await page.getByRole('menuitem', { name: 'Personalizar…' }).click()
    const custom = page.getByRole('dialog', { name: 'Recorrência personalizada' })
    await custom.getByLabel('Repetir a cada:').fill('2')
    await snap(page, 'subscriptions-6-custom')
    await custom.getByRole('button', { name: 'Concluir' }).click()
    await expect(fresh.getByText(/^A cada 2 meses/)).toBeVisible()
    await snap(page, 'subscriptions-7-phone')
  })
})
