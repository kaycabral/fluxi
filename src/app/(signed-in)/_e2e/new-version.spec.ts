import { expect, test } from '@e2e/fixtures'

test.describe('new version notice', () => {
  test.use({ authAsUser: true })

  test('offers to reload once a newer build is deployed', async ({ page }) => {
    await page.goto('/painel')
    await expect(page.getByRole('heading', { name: 'Painel' }).first()).toBeVisible()
    const notice = page.getByText('Nova versão disponível')
    // Coming back to the tab is what triggers the check.
    const comeBack = async () => {
      const checked = page.waitForResponse('**/api/version')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      return checked
    }

    // The build that is open is the one being served.
    const response = await comeBack()
    expect(response.headers()['cache-control']).toContain('no-store')
    expect(await response.json()).toEqual({ version: expect.stringMatching(/^[0-9a-f]{40}$/) })
    await expect(notice).toHaveCount(0)

    await page.route('**/api/version', (route) => route.fulfill({ json: { version: 'newer' } }))
    await comeBack()
    await expect(notice).toBeVisible()
    // The reloaded page is the newest again: a check it makes on its own must not find another.
    await page.unroute('**/api/version')
    const reloaded = page.waitForEvent('load')
    await page.getByRole('button', { name: 'Atualizar' }).click()
    await reloaded
    await expect(notice).toHaveCount(0)
  })
})
