import { rows } from '@/db'
import { expect, test } from '@e2e/fixtures'
import { adminClient } from '@e2e/seed'
import type { Page } from '@playwright/test'

/**
 * Configurações → Conexões shows each connection's sign of life (the health
 * the sync recorded): a dot named by its reason, with the reason on hover.
 * Synthetic data only. `E2E_SCREENSHOTS=<dir>` saves the screen for review.
 */

const shots = process.env.E2E_SCREENSHOTS ?? null
const HOUR = 3_600_000

/** Saves the screen for review when `E2E_SCREENSHOTS` names a folder. */
async function snap(page: Page): Promise<void> {
  if (shots !== null) await page.screenshot({ path: `${shots}/ui15-conexoes.png` })
}

test.describe('connection status', () => {
  test.use({ authAsUser: true })

  test.afterEach(async ({ user }) => {
    rows(
      await adminClient().from('bank_feed_items').delete().eq('user_id', user.id).select('item_id'),
    )
  })

  test('shows a health dot per connection with its reason', async ({ page, user }) => {
    const now = Date.now()
    const checked = new Date(now - HOUR).toISOString()
    const at = (ms: number) => new Date(ms).toISOString()
    const owner = { user_id: user.id, space_id: user.scope.spaceId }
    rows(
      await adminClient()
        .from('bank_feed_items')
        .insert([
          {
            item_id: 'e2e-ok',
            label: 'Feedbank',
            ...owner,
            space_source: 'manual',
            item_status: 'UPDATED',
            institution_health: 'ONLINE',
            last_updated_at: at(now - 2 * HOUR),
            next_sync_at: at(now + 20 * HOUR),
            checked_at: checked,
          },
          {
            item_id: 'e2e-warn',
            label: 'Feedcard',
            ...owner,
            space_source: 'manual',
            item_status: 'UPDATING',
            checked_at: checked,
          },
          {
            item_id: 'e2e-error',
            label: 'Feedcred',
            ...owner,
            space_source: 'manual',
            item_status: 'LOGIN_ERROR',
            error_code: 'INVALID_CREDENTIALS',
            checked_at: checked,
          },
        ])
        .select('item_id'),
    )

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/painel#configuracoes/conexoes')
    const settings = page.getByRole('region', { name: 'Conexões e contas' })
    await expect(
      settings.getByRole('button', {
        name: /^Conexão: Atualizada (hoje|ontem) às .*Próxima atualização/,
      }),
    ).toBeVisible()
    await expect(
      settings.getByRole('button', { name: 'Conexão: Atualizando agora…' }),
    ).toBeVisible()
    const reconnect = settings.getByRole('button', {
      name: 'Conexão: O banco pediu nova autorização: reconecte no Meu Pluggy',
    })
    await reconnect.hover()
    await expect(page.getByRole('tooltip')).toContainText('reconecte no Meu Pluggy')
    await snap(page)
  })
})
