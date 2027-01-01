'use client'

import { recordSignupOriginAction } from '@/features/account/adapters/actions/signup-origin'
import { currentArrival } from '@cbrl/next/attribution'
import { track } from '@vercel/analytics'
import { useEffect } from 'react'

async function record(): Promise<void> {
  const recorded = await recordSignupOriginAction(currentArrival())
  // Anonymous count of sign-ups per origin, next to the `arrival` event.
  if (recorded) track('signup', recorded)
}

/** On the first page of a new account: keeps where the person came from. */
export function SignupOrigin() {
  useEffect(() => {
    record().catch(() => undefined)
  }, [])
  return null
}
