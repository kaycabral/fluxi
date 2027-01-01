'use client'

import type { DayCell } from '@/features/ledger/core/calendar-views'
import {
  agendaDays,
  dayAt,
  dayFrom,
  listedMonths,
  type DayLookup,
  type ListPx,
} from '@/features/ledger/core/phone-calendar'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { CALENDAR_TODAY_EVENT, useCalendar } from './context'
import { halt, reducedMotion } from './phone/motion'
import { useSettle } from './phone/use-settle'

/** Drawn beyond each end of the screen (px): a fling never meets an empty list. */
const OVERSCAN_PX = 1600
/** How far the scroll goes before what is drawn moves along. */
const STEP_PX = 400
/**
 * What the list always has under the screen (px) while anything repeats: it only
 * grows when it stops, and a fling must not reach the end before that.
 */
const RUNWAY_PX = 4000
/** Further than this, "Hoje" jumps instead of gliding. */
const GLIDE_PX = 4000

/**
 * Every day that has something, in one scroll with no end nor buttons: "Lista"
 * on a phone, "Programação" on the desktop. Each day's height is known from its rows (`px`), so the whole list has its size from
 * the start and only what is near the screen is drawn. What repeats with no end
 * goes on for as long as one scrolls. The older months arrive
 * behind the user (`useLedgerHistory`) and go in above without moving the day
 * being read.
 */
export function DayScroll({
  lookup,
  px,
  end,
  older,
  centered = false,
  empty = 'Nenhuma transação.',
  onPass,
  onDay,
  children,
}: {
  lookup: DayLookup
  px: ListPx
  /** Room at the end, for what floats over it (px). */
  end: number
  /** Says the older months are still arriving, over the first day; null = it is all there. */
  older: ReactNode
  /** Opens with its date in the middle of the screen: what came before it shows too. */
  centered?: boolean
  /** Said when no day has anything. */
  empty?: string
  /** The day on top while the list moves. */
  onPass: (date: string) => void
  onDay: (date: string) => void
  children: (cell: DayCell) => ReactNode
}) {
  const { data, date, today, pending, marks } = useCalendar()
  const marksOn = useCallback(
    (day: string) => marks.filter((mark) => mark.date === day).length,
    [marks],
  )
  const root = useRef<HTMLDivElement>(null)
  const { from: first, to: last } = listedMonths(data.entries, date, today)
  const above = older === null ? 0 : px.older
  const [room, setRoom] = useState(RUNWAY_PX)
  const latest = useMemo(
    () => agendaDays(lookup, first, last, { px, above, marksOn, room }),
    [lookup, first, last, px, above, marksOn, room],
  )
  // What arrives in the middle of a fling waits for it to stop: placing the list
  // again would cut it short on an iPhone.
  const [moving, setMoving] = useState(false)
  const [laid, setLaid] = useState(latest)
  if (!moving && laid !== latest) setLaid(latest)
  const { days, height } = laid
  const [near, setNear] = useState(0)
  if (!moving && near + RUNWAY_PX > room) setRoom(near + 1.5 * RUNWAY_PX)
  /** What is being read: a day, and how far into it the screen starts. */
  const anchor = useRef<{ date: string; into: number | null }>({ date, into: null })
  /** The date this list last reported or was sent to. */
  const known = useRef(date)
  /** Where the list was put without a finger: stopping there says nothing. */
  const put = useRef<number | null>(null)

  // Before the paint: the date on top when it comes from outside; the day being
  // read where it was when older months go in above it.
  useLayoutEffect(() => {
    if (known.current !== date) {
      known.current = date
      anchor.current = { date, into: null }
    }
    const opening = centered ? -Math.round((root.current?.clientHeight ?? 0) / 2) : 0
    const top = (dayFrom(days, anchor.current.date)?.top ?? 0) + (anchor.current.into ?? opening)
    root.current?.scrollTo({ top, behavior: 'instant' })
    // Not past the end, where the browser stops.
    put.current = root.current?.scrollTop ?? top
    setNear(Math.round(put.current / STEP_PX) * STEP_PX)
  }, [days, date, centered])

  useEffect(() => {
    const onToday = () => {
      const el = root.current
      const top = dayFrom(days, today)?.top
      if (el === null || top === undefined) return
      halt(el, () => {
        const far = Math.abs(el.scrollTop - top) > GLIDE_PX
        put.current = top
        el.scrollTo({ top, behavior: far || reducedMotion() ? 'auto' : 'smooth' })
      })
    }
    window.addEventListener(CALENDAR_TODAY_EVENT, onToday)
    return () => window.removeEventListener(CALENDAR_TODAY_EVENT, onToday)
  }, [days, today])

  const settle = useSettle(() => {
    setMoving(false)
    const at = root.current?.scrollTop
    if (at === undefined || Math.abs(at - (put.current ?? -1)) < 2) return
    known.current = anchor.current.date
    onDay(anchor.current.date)
  })

  return (
    <div
      ref={root}
      role="group"
      aria-label="Dias"
      {...settle}
      onScroll={(event) => {
        settle.onScroll()
        setMoving(true)
        const at = event.currentTarget.scrollTop
        const step = Math.round(at / STEP_PX) * STEP_PX
        if (step !== near) setNear(step)
        const day = dayAt(days, at)
        if (day === undefined) return
        const passed = day.cell.date !== anchor.current.date
        anchor.current = { date: day.cell.date, into: at - day.top }
        if (passed) onPass(day.cell.date)
      }}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]"
    >
      <div className="relative" style={{ height: height + end }}>
        {older}
        {days
          .filter(
            (day) => day.top + day.height > near - OVERSCAN_PX && day.top < near + 2 * OVERSCAN_PX,
          )
          .map((day) => (
            <div
              key={day.cell.date}
              className="absolute inset-x-0"
              style={{ top: day.top, height: day.height - px.gap }}
            >
              {children(day.cell)}
            </div>
          ))}
        {days.length === 0 && !pending && older === null && (
          <p className="text-muted-foreground py-10 text-center text-sm">{empty}</p>
        )}
      </div>
    </div>
  )
}
