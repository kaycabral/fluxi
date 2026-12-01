import { rows } from '@/db'
import { viewerDb } from '@/lib/db'

/**
 * Permanently deletes the session user `userId` and, by cascade, every row of
 * it (`delete_own_account()`, which takes the identity from the verified JWT,
 * never from an argument). `userId` must be the session user (`viewerDb`
 * refuses anyone else). True when the user existed.
 */
export async function deleteAccount(userId: string): Promise<boolean> {
  const client = await viewerDb(userId)
  return rows(await client.rpc('delete_own_account')) === true
}
