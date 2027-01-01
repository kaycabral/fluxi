'use client'

import { markPaidAction, unmarkPaidAction } from '@/features/ledger/adapters/actions/payments'
import type { ActionResult } from '@/features/ledger/core/action-result'
import type { EntryFormValues } from '@/features/ledger/core/entry-form'
import { paidLabel } from '@/features/ledger/core/labels'
import type { Landing } from '@/features/ledger/core/occurrence'
import { dayMonth, payControlLabel, payShortcuts } from '@/features/ledger/core/pay-dates'
import {
  bankSettles,
  landingDate,
  onConnected,
  paymentKeyOf,
} from '@/features/ledger/core/payments'
import { displayName } from '@/features/ledger/core/text-case'
import {
  Button,
  ButtonGroup,
  Calendar,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@cbrl/design'
import {
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  Undo2,
} from 'lucide-react'
import { useOptimistic, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { SwitchRow } from './form-rows'
import { useLedgerUi } from './ledger-shell'

/** "Marcado como pago." / "Desmarcado como recebido.": the toast of a payment write. */
export function paidMessage(amountCents: number, marked: boolean): string {
  return `${marked ? 'Marcado' : 'Desmarcado'} como ${paidLabel(amountCents).toLowerCase()}.`
}

/** Mark (`marked`) or unmark one occurrence: errors become toasts, a success offers "Desfazer". */
function usePaymentWrite(landing: Landing) {
  const { offerUndo } = useLedgerUi()
  const [pending, startTransition] = useTransition()
  const run = (marked: boolean, write: () => Promise<ActionResult>) => {
    startTransition(async () => {
      const result = await write()
      if (!result.ok) toast.error(result.error)
      else offerUndo(result, paidMessage(landing.amountCents, marked))
    })
  }
  return { pending, run }
}

/**
 * Whether the bank answers for this occurrence, so every control here renders
 * nothing: on a connected account a paid mark would say what the bank says.
 */
function useBankSettles(landing: Landing): boolean {
  const { refs } = useLedgerUi()
  return bankSettles(landing, refs.connectedAccountIds, refs.today)
}

/** Paid checkbox of one occurrence (dia a dia). Optimistic; clicks never reach the row. */
export function PaidCheckbox({ landing, paid }: { landing: Landing; paid: boolean }) {
  if (useBankSettles(landing)) return null
  return <EditablePaidCheckbox landing={landing} paid={paid} />
}

function EditablePaidCheckbox({ landing, paid }: { landing: Landing; paid: boolean }) {
  const { offerUndo } = useLedgerUi()
  const [, startTransition] = useTransition()
  const [optimistic, setOptimistic] = useOptimistic(paid)
  const label = paidLabel(landing.amountCents)
  return (
    <Checkbox
      aria-label={`${label}: ${displayName(landing.entry.description)}`}
      checked={optimistic}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onCheckedChange={(checked) => {
        const next = checked === true
        startTransition(async () => {
          setOptimistic(next)
          const key = paymentKeyOf(landing)
          const result = next ? await markPaidAction(key) : await unmarkPaidAction(key)
          if (!result.ok) toast.error(result.error)
          else offerUndo(result, paidMessage(landing.amountCents, next))
        })
      }}
    />
  )
}

/**
 * "Pago"/"Recebido" of the occurrence being edited, in the entry form: a
 * switch with its own label that applies at once (with "Desfazer"), apart
 * from the form's "Salvar".
 */
export function PaidField(props: { landing: Landing; paidOn: string | null; today: string }) {
  if (useBankSettles(props.landing)) return null
  return <EditablePaidField {...props} />
}

function EditablePaidField({
  landing,
  paidOn: initialPaidOn,
  today,
}: {
  landing: Landing
  paidOn: string | null
  today: string
}) {
  const { pending, run } = usePaymentWrite(landing)
  // Local: the form's target is a snapshot, so the switch keeps its own state.
  const [paidOn, setPaidOn] = useState(initialPaidOn)
  const checked = paidOn !== null
  const label = paidLabel(landing.amountCents)
  const key = paymentKeyOf(landing)
  const late = paidOn === null && landingDate(landing) < today
  return (
    <SwitchRow
      id="entry-paid"
      icon={late ? <CircleAlert className="text-destructive" /> : <CircleCheck />}
      label={label}
      description={
        paidOn !== null
          ? `Em ${dayMonth(paidOn)}.`
          : `${late ? 'Atrasada. ' : ''}Marque quando ${landing.amountCents < 0 ? 'pagar' : 'receber'}.`
      }
      checked={checked}
      disabled={pending}
      onChange={(next) => {
        const before = paidOn
        setPaidOn(next ? today : null)
        run(next, async () => {
          const result = next ? await markPaidAction(key) : await unmarkPaidAction(key)
          if (!result.ok) setPaidOn(before)
          return result
        })
      }}
    />
  )
}

/**
 * "Pago"/"Recebido" as a compact toggle for a list row (today's date):
 * hollow until paid (an alert once overdue), filled after. Optimistic.
 */
export function PaidToggle({ landing, paid }: { landing: Landing; paid: boolean }) {
  const settled = useBankSettles(landing)
  const { refs } = useLedgerUi()
  const { pending, run } = usePaymentWrite(landing)
  const [optimistic, setOptimistic] = useOptimistic(paid)
  if (settled) return null
  const label = paidLabel(landing.amountCents).toLowerCase()
  const name = displayName(landing.entry.description)
  const key = paymentKeyOf(landing)
  const late = !optimistic && landingDate(landing) < refs.today
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-pressed={optimistic}
      aria-label={optimistic ? `Desmarcar ${label}: ${name}` : `Marcar como ${label}: ${name}`}
      title={optimistic ? `Desmarcar ${label}` : `${late ? 'Atrasada. ' : ''}Marcar como ${label}`}
      disabled={pending}
      onClick={() => {
        const next = !optimistic
        run(next, async () => {
          setOptimistic(next)
          return next ? markPaidAction(key) : unmarkPaidAction(key)
        })
      }}
    >
      {optimistic && <CircleCheck className="text-success" />}
      {!optimistic && (late ? <CircleAlert className="text-destructive" /> : <Circle />)}
    </Button>
  )
}

/** ISO day ↔ local `Date`: the calendar works in local days. */
function isoToLocalDate(iso: string): Date {
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
}

function localDateToIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * The short visible label: hidden until the nearest `@container` ancestor is
 * wide enough, so narrow widgets get icon-only buttons with the same names.
 */
function ShortLabel({ children }: { children: string }) {
  return <span className="hidden @sm:inline">{children}</span>
}

/**
 * "Pagar"/"Receber" (today) joined to a menu of past dates (ontem,
 * anteontem, no vencimento, outra data… in a calendar). Same width per
 * state, so the rows of a list line up.
 */
export function PayButton({ landing }: { landing: Landing }) {
  if (useBankSettles(landing)) return null
  return <EditablePayButton landing={landing} />
}

function EditablePayButton({ landing }: { landing: Landing }) {
  const { refs } = useLedgerUi()
  const { pending, run } = usePaymentWrite(landing)
  const [pickerOpen, setPickerOpen] = useState(false)
  // Set by "Outra data…": the picker opens only once the menu has closed and
  // returned focus, else that focus move dismisses the brand-new popover.
  const pickAfterClose = useRef(false)
  const today = refs.today
  const label = paidLabel(landing.amountCents)
  const action = `Marcar como ${label.toLowerCase()}`
  const name = displayName(landing.entry.description)
  const key = paymentKeyOf(landing)
  const shortcuts = payShortcuts(today, landingDate(landing))
  const payOn = (paidOn?: string) =>
    run(true, () => markPaidAction(paidOn === undefined ? key : { ...key, paidOn }))

  return (
    <ButtonGroup aria-label={`${action}: ${name}`} className="ml-auto">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="outline"
              className="w-8 px-0 @sm:w-24 @sm:px-3"
              disabled={pending}
              aria-label={`${action}: ${name}`}
              onClick={() => payOn()}
            >
              <Check />
              <ShortLabel>{payControlLabel(landing.amountCents, false)}</ShortLabel>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{action} hoje</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {/* The popover anchors on the menu trigger; only "Outra data…" opens it. */}
      <Popover open={pickerOpen} onOpenChange={(next) => !next && setPickerOpen(false)}>
        <DropdownMenu>
          <PopoverTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="w-7 pl-2!"
                disabled={pending}
                aria-label={`Mais opções: ${name}`}
              >
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
          </PopoverTrigger>
          <DropdownMenuContent
            align="end"
            className="w-max"
            onCloseAutoFocus={(e) => {
              if (!pickAfterClose.current) return
              pickAfterClose.current = false
              e.preventDefault()
              setPickerOpen(true)
            }}
          >
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              {label} em
            </DropdownMenuLabel>
            {shortcuts.map((s) => (
              <DropdownMenuItem key={s.key} onSelect={() => payOn(s.date)}>
                {s.label}
                <span className="text-muted-foreground ml-auto pl-4 text-xs tabular-nums">
                  {dayMonth(s.date)}
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                pickAfterClose.current = true
              }}
            >
              <CalendarDays /> Outra data…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <PopoverContent align="end" className="w-auto p-0" aria-label={`${label} em`}>
          <Calendar
            defaultMonth={isoToLocalDate(today)}
            endMonth={isoToLocalDate(today)}
            disabled={{ after: isoToLocalDate(today) }}
            onDayClick={(date) => {
              setPickerOpen(false)
              payOn(localDateToIso(date))
            }}
          />
        </PopoverContent>
      </Popover>
    </ButtonGroup>
  )
}

/** Undo a payment (the paid items of "A pagar"). */
export function UnpayButton({ landing }: { landing: Landing }) {
  if (useBankSettles(landing)) return null
  return <EditableUnpayButton landing={landing} />
}

function EditableUnpayButton({ landing }: { landing: Landing }) {
  const { pending, run } = usePaymentWrite(landing)
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground w-15 px-0 @sm:w-31 @sm:px-3"
            disabled={pending}
            aria-label={`Desfazer: ${displayName(landing.entry.description)}`}
            onClick={() => run(false, () => unmarkPaidAction(paymentKeyOf(landing)))}
          >
            <Undo2 />
            <ShortLabel>{payControlLabel(landing.amountCents, true)}</ShortLabel>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Desfazer</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

/** Whether a new entry of `date` is taken as already paid: only what is past. */
export const paidByDefault = (date: string, today: string) => date < today

/**
 * "Já foi pago" of a new entry, a line of a grouped list: on for a past date, off for today (still
 * open), and the user has the last word (a bill entered late may be unpaid).
 * Nothing for a future date, nor on a connected account (the bank settles it).
 */
export function NewPaidField({
  id,
  values,
  checked,
  onChange,
}: {
  id: string
  values: Pick<EntryFormValues, 'date' | 'kind' | 'refund' | 'accountId' | 'toAccountId'>
  checked: boolean
  onChange: (paid: boolean) => void
}) {
  const { refs } = useLedgerUi()
  const toAccountId = values.kind === 'transfer' ? values.toAccountId : null
  if (values.date > refs.today) return null
  if (onConnected({ accountId: values.accountId, toAccountId }, refs.connectedAccountIds))
    return null
  const received = values.kind === 'income' || values.refund
  return (
    <SwitchRow
      id={id}
      icon={<CircleCheck />}
      label={received ? 'Já recebi' : 'Já foi pago'}
      checked={checked}
      onChange={onChange}
    />
  )
}
