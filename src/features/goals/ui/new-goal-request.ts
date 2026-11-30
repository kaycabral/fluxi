'use client'

import { useEffect } from 'react'

const EVENT = 'fluxi:new-goal'

/**
 * Asks the mounted goals page to open its "Novo objetivo" dialog: the phone
 * shell's create action, which lives outside the page, triggers the page's
 * own flow instead of a second dialog.
 */
export function requestNewGoal(): void {
  window.dispatchEvent(new Event(EVENT))
}

/** Runs `onRequest` whenever {@link requestNewGoal} is called while mounted. */
export function useNewGoalRequest(onRequest: () => void): void {
  useEffect(() => {
    window.addEventListener(EVENT, onRequest)
    return () => window.removeEventListener(EVENT, onRequest)
  }, [onRequest])
}
