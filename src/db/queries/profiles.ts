import type { FluxiClient } from '../client'

export type Profile = {
  id: string
  displayName: string | null
  avatarUrl: string | null
}

/** Null when the profile does not exist or is not the session user's (RLS). */
export async function getProfile(db: FluxiClient, id: string): Promise<Profile | null> {
  const { data, error } = await db
    .from('profiles')
    .select('id, display_name, avatar_url')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? { id: data.id, displayName: data.display_name, avatarUrl: data.avatar_url } : null
}
