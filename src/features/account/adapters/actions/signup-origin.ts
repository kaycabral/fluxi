'use server'

import { getServerUser } from '@/lib/auth/server'
import { viewerDb } from '@/lib/db'
import { logger } from '@cbrl/log'
import { parseArrival, type Arrival } from '@cbrl/next/attribution'
import { forgetNewAccount } from '../new-account'
import { recordSignupOrigin } from '../signup-origin.write'

const DIRECT: Arrival = { channel: 'direct', source: 'direct', medium: null, campaign: null }

/**
 * Keeps where a new account came from; whatever the browser says is checked
 * here and in the database. Answers what was recorded, or null. Never in the
 * way of the person: a failure is only logged.
 */
export async function recordSignupOriginAction(arrival: unknown): Promise<Arrival | null> {
  const user = await getServerUser()
  if (user === null) return null
  const origin = parseArrival(arrival) ?? DIRECT
  try {
    const recorded = await recordSignupOrigin(await viewerDb(user.id), origin)
    await forgetNewAccount()
    return recorded ? origin : null
  } catch (error) {
    logger.warn('signup origin not recorded', { err: error })
    return null
  }
}
