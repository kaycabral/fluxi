'use client'

import { useEffect, useMemo, useRef } from 'react'
import { halting } from './motion'

/** Quiet time after the last scroll event that counts as stopped (ms). */
const SETTLE_MS = 120

/**
 * Handlers that call `onSettle` once a scroller has stopped and no finger holds
 * it (`scrollend` is still missing from older iPhones).
 */
export function useSettle(onSettle: () => void) {
  const latest = useRef(onSettle)
  useEffect(() => {
    latest.current = onSettle
  })
  const state = useRef<{ timer: number; held: boolean }>({ timer: 0, held: false })
  useEffect(() => {
    const current = state.current
    return () => window.clearTimeout(current.timer)
  }, [])
  return useMemo(() => {
    const wait = () => {
      window.clearTimeout(state.current.timer)
      if (state.current.held) return
      state.current.timer = window.setTimeout(() => {
        if (halting()) wait()
        else latest.current()
      }, SETTLE_MS)
    }
    const release = () => {
      state.current.held = false
      wait()
    }
    return {
      onScroll: wait,
      onTouchStart: () => {
        state.current.held = true
        window.clearTimeout(state.current.timer)
      },
      onTouchEnd: release,
      onTouchCancel: release,
    }
  }, [])
}
