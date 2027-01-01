import { NO_REPEAT, type EntryFormValues } from '@/features/ledger/core/entry-form'
import { fullDate, monthLabel } from '@/features/ledger/core/format'
import { isRepeating, isSameRule, nextAfter } from '@/features/ledger/core/repeat-change'
import type { SeriesRef } from '@/features/ledger/core/series'
import { CalendarSync, Repeat } from 'lucide-react'
import { SwitchRow } from './form-rows'
import { describeValue, RepeatMenu, type RepeatValue } from './repeat-field'

type RepeatPatch = Pick<EntryFormValues, 'recurrence' | 'subscription'>

/** "Assinatura": a service one can cancel. It repeats by definition, so turning it on says that too. */
export function SubscriptionSwitch({
  values,
  onChange,
}: {
  values: RepeatPatch
  onChange: (patch: Partial<RepeatPatch>) => void
}) {
  return (
    <SwitchRow
      id="entry-subscription"
      icon={<CalendarSync />}
      label="Assinatura"
      description="Serviço que você pode cancelar. Repete e aparece em Assinaturas."
      checked={values.subscription}
      onChange={(subscription) =>
        onChange(
          subscription && !isRepeating(values)
            ? { subscription, recurrence: 'monthly' }
            : { subscription },
        )
      }
    />
  )
}

/** What the switch says under it: the rule and its next date, or when it ended. */
function hintOf(date: string, value: RepeatValue, { today, series, ended }: RepeatContext): string {
  if (value.recurrence === 'none') {
    return ended?.endMonth == null
      ? 'Prevê as próximas a partir desta.'
      : `Encerrada em ${monthLabel(ended.endMonth)}.`
  }
  const rule = describeValue(date, value)
  const own = {
    ...value,
    startMonth: date.slice(0, 7),
    day: Number(date.slice(8, 10)),
    endMonth: value.endMonth === '' ? null : value.endMonth,
  }
  const at =
    series !== null && isSameRule(series, value) ? { ...series, endMonth: own.endMonth } : own
  const next = nextAfter(at, date > today ? date : today)
  return next === null ? `${rule}.` : `${rule}. Próxima em ${fullDate(next)}.`
}

type RepeatContext = {
  today: string
  /** The series a bank transaction belongs to. */
  series: SeriesRef | null
  /** The one that is over (`endedSeriesOf`): turned on, it goes on as it was. */
  ended: SeriesRef | null
}

/** "Repete": one tap for every month, on any transaction; the rarer repetitions are in the menu under it. */
export function RepeatSwitch({
  id,
  date,
  value,
  onChange,
  context,
  children,
}: {
  id: string
  /** `YYYY-MM-DD` of the transaction. */
  date: string
  value: RepeatValue
  onChange: (value: RepeatValue) => void
  context: RepeatContext
  children?: React.ReactNode
}) {
  const { recurrence, repeatEvery, monthBy } = context.ended ?? {
    ...NO_REPEAT,
    recurrence: 'monthly' as const,
  }
  return (
    <SwitchRow
      id={id}
      icon={<Repeat />}
      label="Repete"
      description={hintOf(date, value, context)}
      checked={value.recurrence !== 'none'}
      onChange={(on) =>
        onChange({ ...NO_REPEAT, ...(on ? { recurrence, repeatEvery, monthBy } : {}) })
      }
    >
      {children}
      <RepeatMenu date={date} value={value} onChange={onChange} />
    </SwitchRow>
  )
}
