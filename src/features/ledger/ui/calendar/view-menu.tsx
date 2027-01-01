'use client'

import type { CalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import {
  CALENDAR_VIEWS,
  VIEW_LABELS,
  VIEW_SHORTCUTS,
  type CalendarViewMode,
} from '@/features/ledger/core/calendar-views'
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@cbrl/design'
import { Settings2 } from 'lucide-react'

/** Google Calendar's view menu: the views with their shortcuts, then the "Mostrar …" switches. */
export function ViewMenu({
  view,
  prefs,
  onView,
  onPrefs,
}: {
  view: CalendarViewMode
  prefs: CalendarPrefs
  onView: (view: CalendarViewMode) => void
  onPrefs: (prefs: CalendarPrefs) => void
}) {
  const label = `Visualização: ${VIEW_LABELS[view]}`
  const content = (
    <DropdownMenuContent align="end" className="w-60">
      <DropdownMenuRadioGroup
        value={view}
        onValueChange={(next) => {
          const option = CALENDAR_VIEWS.find((v) => v === next)
          if (option) onView(option)
        }}
      >
        {CALENDAR_VIEWS.map((option) => (
          <DropdownMenuRadioItem key={option} value={option}>
            {VIEW_LABELS[option]}
            <DropdownMenuShortcut>{VIEW_SHORTCUTS[option]}</DropdownMenuShortcut>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem
        checked={prefs.weekends}
        onCheckedChange={(checked) => onPrefs({ ...prefs, weekends: checked === true })}
      >
        Mostrar fins de semana
      </DropdownMenuCheckboxItem>
    </DropdownMenuContent>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label={label}>
          <Settings2 />
        </Button>
      </DropdownMenuTrigger>
      {content}
    </DropdownMenu>
  )
}
