/** The settings the Edge Functions share, by the name of their secrets. */

export const TOKEN_HEADER = 'x-fluxi-sync-token'

export const ENV_KEYS = {
  pluggyClientId: 'PLUGGY_CLIENT_ID',
  pluggyClientSecret: 'PLUGGY_CLIENT_SECRET',
  itemIds: 'PLUGGY_ITEM_IDS',
  userId: 'FLUXI_SYNC_USER_ID',
  supabaseUrl: 'SUPABASE_URL',
  secretKeys: 'SUPABASE_SECRET_KEYS',
  serviceRoleKey: 'SUPABASE_SERVICE_ROLE_KEY',
  token: 'FLUXI_SYNC_TOKEN',
  holderKeySecret: 'FLUXI_HOLDER_KEY_SECRET',
  /** Signs what Pluggy tells us (`whsec_…`); missing = its calls are refused. */
  webhookSecret: 'PLUGGY_WEBHOOK_SECRET',
} as const

/**
 * A key of the project: the `default` one of the JSON map the runtime provides
 * (`SUPABASE_SECRET_KEYS`), else the legacy variable.
 */
function projectKey(read: (key: string) => string, map: string, legacy: string): string {
  const keys = read(map)
  if (keys !== '') {
    try {
      const parsed: unknown = JSON.parse(keys)
      if (typeof parsed === 'object' && parsed !== null && 'default' in parsed) {
        const value = parsed.default
        if (typeof value === 'string' && value !== '') return value
      }
    } catch {
      // Malformed: fall back to the legacy key below.
    }
  }
  return read(legacy)
}

export const secretKeyOf = (read: (key: string) => string): string =>
  projectKey(read, ENV_KEYS.secretKeys, ENV_KEYS.serviceRoleKey)

/** What the app itself uses: no right of its own. */
export const publishableKeyOf = (read: (key: string) => string): string =>
  projectKey(read, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
