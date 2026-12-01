import { ownerDb } from '@/db/owner'
import { BASE_URL } from '@e2e/constants'
import { expect, test } from '@e2e/fixtures'
import { recreateE2eUser } from '@e2e/seed'
import { sql } from 'drizzle-orm'

/**
 * "Excluir conta" (LGPD) on a throwaway E2E user of its own (not the worker's,
 * which the other specs keep using): the auth user and every row of it are
 * gone and the browser ends signed out on `/`.
 */

const EMAIL = 'e2e+delete-account@fluxi.local'
const PASSWORD = 'e2e-delete-password'

async function rowsOf(userId: string): Promise<number> {
  const { rows } = await ownerDb.db().execute<{ n: number }>(sql`
    select coalesce(sum((xpath('/row/n/text()',
      query_to_xml(format('select count(*) as n from public.%I where user_id = %L', c.table_name, ${userId}::text),
      false, true, '')))[1]::text::int), 0)::int as n
    from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'user_id'`)
  return rows[0]?.n ?? 0
}

async function authUsers(userId: string): Promise<number> {
  const { rows } = await ownerDb
    .db()
    .execute<{ n: number }>(
      sql`select count(*)::int as n from auth.users where id = ${userId}::uuid`,
    )
  return rows[0]?.n ?? 0
}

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
  expect(await rowsOf(userId)).toBeGreaterThan(0)

  await page.goto('/painel#configuracoes/conta')
  await page.getByRole('button', { name: 'Excluir conta' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir conta' }).click()

  await expect(page).toHaveURL(`${BASE_URL}/`)
  expect(await authUsers(userId)).toBe(0)
  expect(await rowsOf(userId)).toBe(0)

  // Signed out: a signed-in page starts the sign-in instead of rendering.
  await page.goto('/painel')
  await expect(page).not.toHaveURL(/\/painel/)
  await context.close()
})
