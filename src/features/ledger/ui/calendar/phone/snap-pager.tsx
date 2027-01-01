'use client'

import { cn } from '@cbrl/design'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CALENDAR_TODAY_EVENT } from '../context'
import { halt, reducedMotion } from './motion'
import { useSettle } from './use-settle'

/** Further than this, a page is jumped to instead of slid to. */
const SLIDE_PAGES = 3

/**
 * Pages side by side, one per swipe (native scroll with snap). Only the pages
 * around the one on screen are rendered. `index` moves it from outside;
 * `onSlide` follows the finger and `onSettle` says where it stopped.
 */
export function SnapPager({
  label,
  count,
  index,
  home,
  perView = 1,
  onSlide,
  onSettle,
  children,
  className,
}: {
  /** Accessible name of the pages. */
  label: string
  count: number
  index: number
  /** The page of today, where "Hoje" brings it even mid-swipe (`index` only changes when it stops). */
  home: number
  /** Pages on screen at once. */
  perView?: number
  onSlide?: (index: number) => void
  onSettle: (index: number) => void
  children: (index: number) => ReactNode
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  /** Where a move from outside is heading: its pages on the way are nobody's choice. */
  const heading = useRef<number | null>(null)
  const placed = useRef(false)
  const [shown, setShown] = useState(index)

  const pageAt = () => {
    const el = root.current
    if (el === null || el.clientWidth === 0) return null
    return Math.round(el.scrollLeft / (el.clientWidth / perView))
  }

  // Leaving the screen only hides it (Next keeps it mounted) and Safari forgets the scroll: place it again.
  useLayoutEffect(
    () => () => {
      placed.current = false
    },
    [],
  )

  useLayoutEffect(() => {
    const el = root.current
    if (el === null) return
    const place = () => {
      el.scrollLeft = index * (el.clientWidth / perView)
    }
    const at = Math.round(el.scrollLeft / (Math.max(1, el.clientWidth) / perView))
    if (!placed.current || Math.abs(at - index) > SLIDE_PAGES || reducedMotion()) {
      if (!placed.current || at !== index) {
        heading.current = index
        place()
      }
    } else if (at !== index) {
      heading.current = index
      el.scrollTo({ left: index * (el.clientWidth / perView), behavior: 'smooth' })
    }
    placed.current = true
    // The page keeps its place when the phone turns.
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      place()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [index, perView])

  useEffect(() => {
    const onToday = () => {
      const el = root.current
      if (el === null || home < 0 || home >= count) return
      heading.current = home
      halt(el, () => {
        const page = el.clientWidth / perView
        const far = Math.abs(el.scrollLeft / Math.max(1, page) - home) > SLIDE_PAGES
        heading.current = home
        el.scrollTo({ left: home * page, behavior: far || reducedMotion() ? 'auto' : 'smooth' })
      })
    }
    window.addEventListener(CALENDAR_TODAY_EVENT, onToday)
    return () => window.removeEventListener(CALENDAR_TODAY_EVENT, onToday)
  }, [home, count, perView])

  const settle = useSettle(() => {
    const at = pageAt()
    const moved = heading.current !== null
    heading.current = null
    if (at !== null && !(moved && at === index)) onSettle(at)
  })

  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      {...settle}
      onTouchStart={() => {
        heading.current = null
        settle.onTouchStart()
      }}
      onWheel={() => {
        heading.current = null
      }}
      onScroll={() => {
        settle.onScroll()
        const at = pageAt()
        if (at === null || at === shown) return
        setShown(at)
        if (heading.current === null) onSlide?.(at)
      }}
      className={cn(
        'flex snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-x-contain',
        className,
      )}
    >
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="min-w-0 shrink-0 snap-start snap-always"
          style={{ width: `${100 / perView}%` }}
        >
          {(Math.abs(i - shown) <= perView + 1 || Math.abs(i - index) <= perView) && children(i)}
        </div>
      ))}
    </div>
  )
}
