import { expect, test } from '@e2e/fixtures'
import type { Page } from '@playwright/test'

test.use({
  authAsUser: true,
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
})

/** A finger drags from (`x`, `y`) by (`dx`, `dy`): real touches, so the browser scrolls and snaps. */
async function drag(page: Page, [x, y]: [number, number], [dx, dy]: [number, number]) {
  const session = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', step: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' ? [] : [{ x: x + (dx * step) / 10, y: y + (dy * step) / 10 }],
    })
  await touch('touchStart', 0)
  for (let step = 1; step <= 10; step += 1) {
    await touch('touchMove', step)
    // One move per frame, as a finger: all at once would read as a violent fling.
    await page.evaluate(() => new Promise(requestAnimationFrame))
  }
  await touch('touchEnd', 10)
  await session.detach()
}

test('the phone calendar swipes through months and days, and zooms in and out', async ({
  page,
}) => {
  await page.goto('/transacoes?modo=mes&data=2026-12-10')
  const title = page.getByRole('heading', { level: 1 })
  await expect(page.locator('[data-phone-day="2026-12-10"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // One month per swipe, up.
  await drag(page, [195, 330], [0, -230])
  await expect(title).toContainText('Janeiro 2027')
  await expect(page).toHaveURL(/data=2027-01-/)

  // Compact: a tapped day opens, and a swipe goes to the next one.
  await page.getByRole('button', { name: /^Visualização/ }).click()
  await page.getByRole('menuitemradio', { name: 'Compacto' }).click()
  await page.locator('[data-phone-day="2027-01-06"]').click()
  await expect(page).toHaveURL(/modo=dia&data=2027-01-06/)
  await expect(page.locator('[data-phone-strip]')).toBeVisible()
  await drag(page, [340, 500], [-280, 0])
  await expect(page).toHaveURL(/data=2027-01-07/)

  // The title goes out: the month, then the year.
  await page.getByRole('button', { name: /voltar para o mês/ }).click()
  await expect(page).toHaveURL(/modo=mes/)
  await page.getByRole('button', { name: /voltar para o ano/ }).click()
  await expect(title).toHaveText('2027')
  await page.getByRole('button', { name: 'Março de 2027' }).click()
  await expect(title).toContainText('Março 2027')
})

test('a search lists what it finds over the calendar and gives the view back', async ({ page }) => {
  await page.goto('/transacoes?modo=mes&data=2026-12-10')
  const tools = page.getByRole('group', { name: 'Busca e filtros' })
  await tools.getByRole('button', { name: 'Buscar transações' }).click()
  const field = page.getByRole('searchbox', { name: 'Buscar transações' })
  await expect(field).toBeFocused()
  await field.fill('nada parecido')
  await expect(page).toHaveURL(/q=nada\+parecido/)
  await expect(page.getByText('Nenhuma transação com “nada parecido”.')).toBeVisible()
  // By key: in development the Next badge sits over it.
  await page.getByRole('button', { name: 'Fechar buscar transações' }).press('Enter')
  await expect(page).toHaveURL(/\?modo=mes&data=2026-12-10$/)
  await expect(page.locator('[data-phone-day="2026-12-10"]')).toBeVisible()
  await expect(tools).toBeVisible()
})
