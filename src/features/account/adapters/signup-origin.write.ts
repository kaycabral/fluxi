import type { FluxiClient } from '@/db'
import type { Arrival } from '@cbrl/next/attribution'

/** True when this call recorded it: once per person, while the account is new. */
export async function recordSignupOrigin(db: FluxiClient, arrival: Arrival): Promise<boolean> {
  const { data } = await db
    .rpc('record_signup_origin', {
      p_channel: arrival.channel,
      p_source: arrival.source,
      ...(arrival.medium !== null && { p_medium: arrival.medium }),
      ...(arrival.campaign !== null && { p_campaign: arrival.campaign }),
    })
    .throwOnError()
  return data
}
