'use client'

import { useSyncExternalStore } from 'react'

/** The exact complement of Tailwind's `md`, as the DS shell decides its phone layout. */
const PHONE_QUERY = '(width < 48rem)'

function subscribe(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Phone or not; null on the server and while hydrating (CSS picks the layout meanwhile). */
export function usePhone(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => null,
  )
}
