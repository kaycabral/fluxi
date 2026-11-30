'use client'

import { cn, RadioGroup, RadioGroupItem } from '@cbrl/design'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useSyncExternalStore } from 'react'

/*
 * Candidate for `@cbrl/design`: the standard theme choice of every settings
 * modal (system, light, dark), on top of the `ThemeProvider` (next-themes)
 * the DS already ships. Free of app imports so it can move as is.
 */

export type ThemeChoice = 'system' | 'light' | 'dark'

export type ThemeSettingLabels = {
  group: string
  system: string
  light: string
  dark: string
}

const DEFAULT_LABELS: ThemeSettingLabels = {
  group: 'Theme',
  system: 'System',
  light: 'Light',
  dark: 'Dark',
}

const CHOICES = [
  { value: 'system', icon: Monitor },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
] as const satisfies readonly { value: ThemeChoice; icon: unknown }[]

const subscribeNothing = () => () => {}

/** True once hydrated: next-themes only knows the stored theme in the browser. */
function useHydrated() {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
}

/** Three tiles (system, light, dark); the choice is stored by next-themes. */
export function ThemeSetting({
  labels: labelsProp,
  className,
}: {
  labels?: Partial<ThemeSettingLabels>
  className?: string
}) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const { theme, setTheme } = useTheme()
  const hydrated = useHydrated()
  const value = hydrated ? (theme ?? 'system') : undefined

  return (
    <RadioGroup
      aria-label={labels.group}
      value={value}
      onValueChange={setTheme}
      className={cn('grid grid-cols-3 gap-2', className)}
    >
      {CHOICES.map(({ value: choice, icon: Icon }) => (
        <label
          key={choice}
          className="border-input hover:bg-muted/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5 has-focus-visible:ring-ring/50 flex cursor-pointer flex-col items-center gap-2 rounded-lg border p-3 text-sm transition-colors has-focus-visible:ring-3"
        >
          <Icon aria-hidden className="text-muted-foreground size-5" />
          <span>{labels[choice]}</span>
          <RadioGroupItem value={choice} aria-label={labels[choice]} className="sr-only" />
        </label>
      ))}
    </RadioGroup>
  )
}
