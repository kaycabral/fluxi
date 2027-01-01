/**
 * How the user's banks reach Fluxi: with the app's own Pluggy access (`app`,
 * the feed's owner), or with one the user brings from the Pluggy Passport
 * (`none` = not yet; `refused` = Pluggy no longer takes it).
 */
export type PluggyAccessState = 'app' | 'none' | 'active' | 'refused'

/** `stored` is what the database says of an access the user brought; null = never one. */
export function accessStateOf(stored: string | null, hasConnections: boolean): PluggyAccessState {
  if (stored === null) return hasConnections ? 'app' : 'none'
  return stored === 'active' || stored === 'refused' ? stored : 'none'
}
