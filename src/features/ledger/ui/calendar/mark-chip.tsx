'use client'

import type { AssetMark } from '@/features/assets/core/assets'
import { cn } from '@cbrl/design'
import { Landmark } from 'lucide-react'
import Link from 'next/link'
import { useCalendar } from './context'

/** What is due on `date` without being a transaction. */
export function useMarks(): (date: string) => AssetMark[] {
  const { marks } = useCalendar()
  return (date) => marks.filter((mark) => mark.date === date)
}

/** A reminder on the calendar (an investment is due); goes to "Patrimônio". */
export function MarkChip({
  mark,
  variant = 'chip',
}: {
  mark: AssetMark
  variant?: 'chip' | 'row'
}) {
  return (
    <Link
      href="/patrimonio"
      title={mark.label}
      className={cn(
        'flex w-full min-w-0 items-center gap-1.5',
        variant === 'chip'
          ? 'bg-warning-muted text-warning-muted-foreground h-5 rounded px-1.5 text-xs leading-5'
          : 'hover:bg-muted active:bg-muted min-h-11 rounded-md px-2 py-1.5 text-sm',
      )}
    >
      <Landmark aria-hidden className="text-warning size-3.5 shrink-0" />
      <span className="truncate">{mark.label}</span>
    </Link>
  )
}
