import { BASE_URL } from '@e2e/constants'
import { expect, test } from '@e2e/fixtures'
import { recreateE2eUser } from '@e2e/seed'
import { authUserCount, rowsOfUser } from '@e2e/sql'

/**
 * "Excluir conta" (LGPD) on a throwaway E2E user of its own (not the worker's,
 * which the other specs keep using): the auth user and every row of it are
 * gone and the browser ends signed out on `/`.
 */

const EMAIL = 'e2e+delete-account@fluxi.local'
const PASSWORD = 'e2e-delete-password'

test('deletes the account and all its data, then signs out', async ({ browser }) => {
  const userId = await recreateE2eUser({ email: EMAIL, password: PASSWORD, displayName: 'Apagar' })
  const context = await browser.newContext({ baseURL: BASE_URL })
  const res = await context.request.post('/api/e2e-signin', {
    data: { email: EMAIL, password: PASSWORD },
  })
  expect(res.ok()).toBeTruthy()

  const page = await context.newPage()
  await page.goto('/painel')
  // The first load creates the personal space and its defaults.
  await expect(page.getByRole('main')).toBeVisible()
  expect(await rowsOfUser(userId)).toBeGreaterThan(0)

  await page.goto('/painel#configuracoes/conta')
  await page.getByRole('button', { name: 'Excluir conta' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir conta' }).click()

  await expect(page).toHaveURL(`${BASE_URL}/`)
  expect(await authUserCount(userId)).toBe(0)
  expect(await rowsOfUser(userId)).toBe(0)

  // Signed out: a signed-in page starts the sign-in instead of rendering.
  await page.goto('/painel')
  await expect(page).not.toHaveURL(/\/painel/)
  await context.close()
})
