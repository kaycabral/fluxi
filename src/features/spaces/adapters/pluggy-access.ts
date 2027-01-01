import { viewerDb } from '@/lib/db'
import 'server-only'

/** What the database says of the access the user brought (never the access); null = never one. */
export async function storedPluggyAccess(userId: string): Promise<string | null> {
  const { data, error } = await (await viewerDb(userId)).rpc('own_pluggy_access')
  if (error) throw error
  return typeof data === 'string' ? data : null
}

/** Forgets the access; what its banks brought stays. */
export async function removePluggyAccess(userId: string): Promise<void> {
  const { error } = await (await viewerDb(userId)).rpc('remove_own_pluggy_access')
  if (error) throw error
}
