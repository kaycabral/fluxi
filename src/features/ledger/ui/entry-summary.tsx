'use client'

import { useTimeZone } from '@/components/time-zone'
import { accountLabel, accountName } from '@/features/ledger/core/account-filter'
import { counterpartyInfo, isPerson } from '@/features/ledger/core/counterparty'
import type { EditTarget } from '@/features/ledger/core/entry-form'
import { dayLongLabel, formatMoney, formatSignedMoney } from '@/features/ledger/core/format'
import { RECURRENCE_LABELS } from '@/features/ledger/core/labels'
import { momentText } from '@/features/ledger/core/moment'
import { landingDate } from '@/features/ledger/core/payments'
import { repeatMarkOf } from '@/features/ledger/core/series'
import type { Entry } from '@/features/ledger/core/types'
import { type LedgerRefs } from '@/features/ledger/core/view'
import { GroupedList } from '@cbrl/design'
import { ArrowRight, Repeat, Store } from 'lucide-react'
import type { ReactNode } from 'react'
import { AccountMark } from './account-mark'
import { EntryHead } from './entry-head'
import { FormRow, ModeFade } from './form-rows'
import { PersonName } from './person-name'

/**
 * What a transaction is, told rather than asked: its color, name, amount, day
 * and time, as an event of Apple's Calendar. What the user can change is below
 * it, or behind "Editar".
 */
export function EntrySummary({
  target,
  date,
  refs,
  title,
}: {
  target: EditTarget
  /** `YYYY-MM-DD`, when there is no occurrence to tell it. */
  date: string
  refs: LedgerRefs
  /** The name, or the field that edits it. */
  title: ReactNode
}) {
  const { entry, landing } = target
  const timeZone = useTimeZone()
  const day = landing === undefined ? date : landingDate(landing)
  const time = momentText(entry.occurredAt, timeZone, day)
  const cents = landing?.amountCents ?? target.entry.amountCents
  const repeats = repeatText(target, refs)
  const note = noteOf(entry)
  return (
    <ModeFade animated>
      <EntryHead entry={entry} budgetGroups={refs.budgetGroups}>
        <div className="grid min-w-0 flex-1 gap-0.5">
          {title}
          <p className="text-lg font-medium tabular-nums">
            {entry.kind === 'transfer' ? formatMoney(Math.abs(cents)) : formatSignedMoney(cents)}
          </p>
          <p className="text-sm">
            <span className="inline-block first-letter:uppercase">{dayLongLabel(day)}</span>
            {time !== null && ` às ${time}`}
          </p>
          {repeats !== null && (
            <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
              <Repeat aria-hidden className="size-3.5 shrink-0" />
              {repeats}
            </p>
          )}
          {note !== null && <p className="text-muted-foreground text-sm">{note}</p>}
        </div>
      </EntryHead>
      <GroupedList aria-label="Movimentação">
        <AccountRow entry={entry} refs={refs} />
        <CounterpartyRow entry={entry} />
      </GroupedList>
    </ModeFade>
  )
}

function AccountRow({ entry, refs }: { entry: Entry; refs: LedgerRefs }) {
  return (
    <FormRow
      icon={<AccountMark accountId={entry.accountId} data={refs} />}
      label={
        entry.kind === 'transfer' ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <AccountNamed accountId={entry.accountId} refs={refs} />
            <ArrowRight aria-label="para" className="text-muted-foreground size-4 shrink-0" />
            <span aria-hidden className="flex">
              <AccountMark accountId={entry.toAccountId} data={refs} />
            </span>
            <AccountNamed accountId={entry.toAccountId} refs={refs} />
          </span>
        ) : (
          <AccountNamed accountId={entry.accountId} refs={refs} />
        )
      }
    />
  )
}

/** The account's own name: its bank is the logo beside it, said only to screen readers. */
function AccountNamed({ accountId, refs }: { accountId: string | null; refs: LedgerRefs }) {
  return (
    <span className="truncate">
      <span aria-hidden>{accountName(accountId, refs.accounts)}</span>
      <span className="sr-only">{accountLabel(accountId, refs.accounts, refs.banks)}</span>
    </span>
  )
}

/** Who the bank says it was with; a person can be named. */
function CounterpartyRow({ entry }: { entry: Entry }) {
  if (isPerson(entry)) return <PersonName entry={entry} />
  const info = counterpartyInfo(entry)
  if (info === null) return null
  return (
    <FormRow
      icon={<Store />}
      label={
        <>
          <span className="sr-only">{info.label}: </span>
          {info.text}
        </>
      }
    />
  )
}

/** "Todo mês", "Assinatura · Todo ano"; null for a single one. */
function repeatText({ entry }: EditTarget, refs: LedgerRefs): string | null {
  const mark = repeatMarkOf(entry, refs.series)
  if (mark === null) return null
  const every = RECURRENCE_LABELS[entry.recurrence === 'none' ? 'monthly' : entry.recurrence]
  const label = mark === 'subscription' ? `Assinatura · ${every}` : every
  return entry.repeatSource === 'detected' ? `${label} · detectada pelo Fluxi` : label
}

/** What the forecast of a card's bill is: the user never entered it. */
function noteOf(entry: Entry): string | null {
  return entry.repeatSource === 'bill' && entry.recurrence === 'none'
    ? 'Previsão da fatura pelo que o banco já informou. Sai quando o pagamento cair.'
    : null
}
