import { BASE_URL } from '@e2e/constants'
import { expect, test } from '@e2e/fixtures'

// "Signed in" is decided from verified claims, never from the cookie name.
test.describe('login with an auth cookie that does not verify', () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies([
      { name: 'sb-xxx-auth-token', value: 'base64-bm90LWEtc2Vzc2lvbg', url: BASE_URL },
    ])
  })

  test('the login opens instead of bouncing', async ({ page }) => {
    await page.goto('/login')
    await expect(page).toHaveURL('/login')
    await expect(page.getByRole('heading', { name: 'Entre na sua conta' })).toBeVisible()
  })

  test('the landing stays reachable', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL('/')
  })

  test('the installed app (/start) lands on the login back to the painel', async ({ page }) => {
    await page.goto('/start?source=pwa')
    await expect(page).toHaveURL('/login?next=%2Fpainel')
  })
})

test.describe('login with a valid session', () => {
  test.use({ authAsUser: true })

  test('the login sends the user into the painel', async ({ page }) => {
    await page.goto('/login')
    await expect(page).toHaveURL(/\/painel$/)
  })

  test('the installed app (/start) opens the painel', async ({ page }) => {
    await page.goto('/start?source=pwa')
    await expect(page).toHaveURL(/\/painel$/)
  })
})
