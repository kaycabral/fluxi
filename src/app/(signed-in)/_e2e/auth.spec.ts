import { waitForGoogleSignIn } from '@e2e/auth'
import { expect, test } from '@e2e/fixtures'

test.describe('signed in', () => {
  test.use({ authAsUser: true })

  // Infra smoke: the /api/e2e-signin session cookies load into the browser and
  // the user reaches /painel without being bounced to the login.
  test('reaches /painel with the session from /api/e2e-signin', async ({ page }) => {
    await page.goto('/painel')
    await expect(page).toHaveURL(/\/painel$/)
    // The dashboard is the main view, in the new sidebar layout.
    await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Seções' })
    for (const name of ['Painel', 'Transações', 'Orçamento']) {
      await expect(nav.getByRole('link', { name })).toBeVisible()
    }
  })

  test('the old /painel/lancamentos address lands on Transações', async ({ page }) => {
    const response = await page.request.get('/painel/lancamentos', { maxRedirects: 0 })
    expect(response.status()).toBe(308)
    await page.goto('/painel/lancamentos')
    await expect(page).toHaveURL(/\/transacoes$/)
    await expect(page.getByRole('radiogroup', { name: 'Visualização' })).toBeVisible()
  })

  test('the calendar became Transações: its links keep the view and the filters', async ({
    page,
  }) => {
    for (const address of ['/calendario', '/painel/calendario']) {
      const response = await page.request.get(`${address}?modo=semana&tipo=expense`, {
        maxRedirects: 0,
      })
      expect(response.status()).toBe(308)
      expect(response.headers().location).toBe('/transacoes?modo=semana&tipo=expense')
    }
  })

  test('screens moved out of /painel keep their old links, query included', async ({ page }) => {
    const response = await page.request.get('/painel/orcamento/2026-11?modo=semana', {
      maxRedirects: 0,
    })
    expect(response.status()).toBe(308)
    expect(response.headers().location).toBe('/orcamento/2026-11?modo=semana')
  })

  test('the space menu holds the account, the settings and sign-out', async ({ page, user }) => {
    await page.goto('/painel')
    await page
      .getByRole('button', { name: 'Espaço: Pessoal. Trocar de espaço e abrir a conta' })
      .click()
    const menu = page.getByRole('menu')
    await expect(menu).toContainText(user.email)
    await expect(menu.getByRole('menuitem', { name: 'Sair' })).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Configurações' }).click()
    await expect(page).toHaveURL(/\/painel#configuracoes\/conta$/)
    const settings = page.getByRole('dialog', { name: 'Configurações' })
    await expect(settings.getByRole('region', { name: 'Conta' })).toContainText(user.email)
    await settings.getByRole('searchbox', { name: 'Buscar configurações' }).fill('conexao')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/painel#configuracoes\/conexoes$/)
    await expect(page.getByRole('region', { name: 'Conexões' })).toContainText(
      'Nenhuma conta neste espaço.',
    )
    // The first Escape clears the search, the second closes the settings.
    await page.keyboard.press('Escape')
    await expect(settings).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings).toBeHidden()
    await expect(page).toHaveURL(/\/painel$/)

    // The settings and the old connections addresses open the painel with the modal.
    for (const address of ['/painel/configuracoes', '/painel/conexoes']) {
      await page.goto(address)
      await expect(page).toHaveURL(/\/painel#configuracoes\/conexoes$/)
      await expect(page.getByRole('region', { name: 'Conexões' })).toBeVisible()
    }
  })

  test('a same-page hash change opens the settings and keeps the hash', async ({ page }) => {
    await page.goto('/painel')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible()
    // Only the fragment changes: the browser navigates in the same document.
    await page.goto('/painel#configuracoes/regras')
    await expect(page.getByRole('region', { name: 'Regras' })).toBeVisible()
    await expect(page).toHaveURL(/\/painel#configuracoes\/regras$/)
    await page.getByRole('button', { name: 'Conexões' }).click()
    await expect(page).toHaveURL(/\/painel#configuracoes\/conexoes$/)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page).toHaveURL(/\/painel$/)
  })

  test('/ sends a signed-in user to /painel', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/painel$/)
  })
})

test.describe('signed out', () => {
  test('sends /transacoes to the login, keeping the page as next', async ({ page }) => {
    await page.goto('/transacoes')
    await expect(page).toHaveURL(/\/login\?next=%2Ftransacoes$/)
    await expect(page.getByRole('heading', { name: 'Entre na sua conta' })).toBeVisible()
  })

  test('the login starts the Google sign-in back to the requested page', async ({ page }) => {
    await page.goto('/login?next=%2Ftransacoes')
    const signIn = waitForGoogleSignIn(page)
    await page.getByRole('button', { name: 'Continuar com Google' }).click()
    await expect(signIn).resolves.toEqual({ callbackPath: '/auth/callback', next: '/transacoes' })
  })

  test('the landing leads to the login', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Entrar' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('link', { name: 'Termos de Uso' })).toHaveAttribute(
      'href',
      '/termos',
    )
  })
})
