/** Remembers the device's IANA time zone, so the server renders the user's day and hours. */
export const TIME_ZONE_COOKIE = 'fluxi_tz'

/** Until the device says otherwise. */
export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo'

/** `raw` when it is a time zone this runtime knows, else {@link DEFAULT_TIME_ZONE}. */
export function timeZoneOf(raw: string | undefined): string {
  if (!raw) return DEFAULT_TIME_ZONE
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: raw })
    return raw
  } catch {
    return DEFAULT_TIME_ZONE
  }
}
