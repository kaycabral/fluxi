'use client'

import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { bankFilter } from '@/features/ledger/core/account-filter'
import { groupEmoji } from '@/features/ledger/core/category-emoji'
import { monthTitle } from '@/features/ledger/core/format'
import { GROUP_DOT_CLASSES } from '@/features/ledger/core/labels'
import type { Month } from '@/features/ledger/core/month'
import type { Account, Bank, BudgetGroup, Category } from '@/features/ledger/core/types'
import {
  cn,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@cbrl/design'

/**
 * Selects shared by the views and the entry sheet. Radix refuses an empty item
 * value, so "all"/"none" options use {@link EMPTY} and the components speak
 * `''` to their callers.
 */
export const EMPTY = '__empty__'

const toSelect = (value: string) => (value === '' ? EMPTY : value)
const fromSelect = (value: string) => (value === EMPTY ? '' : value)

type BaseProps = {
  id?: string
  name?: string
  value: string
  onValueChange: (value: string) => void
  'aria-label'?: string
  className?: string
  disabled?: boolean
  /** `plain`: the value of a list row, with no box. */
  variant?: 'outline' | 'plain'
}

/** An option with what stands for it (a logo, an emoji, a color) before its name, in the list and in the trigger. */
function Marked({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2 align-middle">
      <span className="shrink-0">{mark}</span> <span className="truncate">{children}</span>
    </span>
  )
}

/** The accounts, each by its bank's logo and its own name. */
export function AccountSelect({
  banks,
  accounts,
  withBanks = false,
  allLabel,
  placeholder = 'Escolha a conta',
  ...props
}: BaseProps & {
  banks: readonly Bank[]
  accounts: readonly Account[]
  /** Offer `Banco (todas)` options (filters). */
  withBanks?: boolean
  /** Offer an "all accounts" option with this label (filters). */
  allLabel?: string
  placeholder?: string
}) {
  return (
    <Select
      name={props.name}
      value={allLabel === undefined && props.value === '' ? '' : toSelect(props.value)}
      onValueChange={(v) => props.onValueChange(fromSelect(v))}
      disabled={props.disabled}
    >
      <SelectTrigger
        size="sm"
        id={props.id}
        aria-label={props['aria-label']}
        variant={props.variant}
        className={props.className ?? (props.variant === 'plain' ? undefined : 'w-full')}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allLabel !== undefined && <SelectItem value={EMPTY}>{allLabel}</SelectItem>}
        {banks.map((bank) => {
          const own = accounts.filter((a) => a.bankId === bank.id)
          if (own.length === 0) return null
          return (
            <SelectGroup key={bank.id}>
              {withBanks && (
                <SelectItem value={bankFilter(bank.id)}>{bank.name} (todas)</SelectItem>
              )}
              {own.map((account) => (
                <SelectItem key={account.id} value={account.id}>
                  <Marked mark={<BankLogo name={bank.name} size="row" />}>{account.name}</Marked>
                </SelectItem>
              ))}
            </SelectGroup>
          )
        })}
      </SelectContent>
    </Select>
  )
}

/** Categories grouped by group name; `withGroups` adds `Grupo (todas)` (value `g:<group>`). */
export function CategorySelect({
  categories,
  withGroups = false,
  emptyLabel,
  placeholder = 'Escolha…',
  ...props
}: BaseProps & {
  categories: readonly Category[]
  withGroups?: boolean
  emptyLabel?: string
  placeholder?: string
}) {
  const groups = [...new Set(categories.map((c) => c.groupName))]
  return (
    <Select
      name={props.name}
      value={emptyLabel === undefined && props.value === '' ? '' : toSelect(props.value)}
      onValueChange={(v) => props.onValueChange(fromSelect(v))}
      disabled={props.disabled}
    >
      <SelectTrigger
        size="sm"
        id={props.id}
        aria-label={props['aria-label']}
        variant={props.variant}
        className={props.className ?? (props.variant === 'plain' ? undefined : 'w-full')}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {emptyLabel !== undefined && <SelectItem value={EMPTY}>{emptyLabel}</SelectItem>}
        {groups.map((group) => (
          <SelectGroup key={group}>
            <SelectLabel>
              {[groupEmoji(group, categories), group].filter(Boolean).join(' ')}
            </SelectLabel>
            {withGroups && <SelectItem value={`g:${group}`}>{group} (todas)</SelectItem>}
            {categories
              .filter((c) => c.groupName === group)
              .map((c) => (
                <SelectItem key={c.id} value={c.id} textValue={c.name}>
                  <Marked
                    mark={
                      // In the open list the group's heading already has it.
                      <span aria-hidden className="in-data-[slot=select-content]:hidden">
                        {groupEmoji(group, categories)}
                      </span>
                    }
                  >
                    {c.name}
                  </Marked>
                </SelectItem>
              ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

export function MonthSelect({ months, ...props }: BaseProps & { months: readonly Month[] }) {
  return (
    <Select
      name={props.name}
      value={props.value}
      onValueChange={props.onValueChange}
      disabled={props.disabled}
    >
      <SelectTrigger
        size="sm"
        id={props.id}
        aria-label={props['aria-label']}
        variant={props.variant}
        className={props.className ?? (props.variant === 'plain' ? undefined : 'w-full')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {months.map((m) => (
          <SelectItem key={m} value={m}>
            {monthTitle(m)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * Budget group picker: the active budget groups in the user's order, plus the current value
 * when it points at an archived budget group (so an old entry keeps showing its budget group).
 */
export function BudgetGroupSelect({
  budgetGroups,
  emptyLabel,
  placeholder = '–',
  ...props
}: BaseProps & {
  budgetGroups: readonly BudgetGroup[]
  emptyLabel?: string
  placeholder?: string
}) {
  const options = [...budgetGroups]
    .filter((p) => !p.archived || p.key === props.value)
    .sort((a, b) => a.sort - b.sort)
  return (
    <Select
      name={props.name}
      value={emptyLabel === undefined && props.value === '' ? '' : toSelect(props.value)}
      onValueChange={(v) => props.onValueChange(fromSelect(v))}
      disabled={props.disabled}
    >
      <SelectTrigger
        size="sm"
        id={props.id}
        aria-label={props['aria-label']}
        variant={props.variant}
        className={props.className ?? (props.variant === 'plain' ? undefined : 'w-full')}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {emptyLabel !== undefined && <SelectItem value={EMPTY}>{emptyLabel}</SelectItem>}
        {options.map((budgetGroup) => (
          <SelectItem key={budgetGroup.key} value={budgetGroup.key}>
            <Marked
              mark={
                <span
                  aria-hidden
                  className={cn(
                    'block size-2.5 rounded-full',
                    GROUP_DOT_CLASSES[budgetGroup.color],
                  )}
                />
              }
            >
              {budgetGroup.name}
            </Marked>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** A plain options select (`[value, label]` pairs; `''` allowed). */
export function OptionSelect({
  options,
  ...props
}: BaseProps & { options: readonly (readonly [string, string])[] }) {
  return (
    <Select
      name={props.name}
      value={toSelect(props.value)}
      onValueChange={(v) => props.onValueChange(fromSelect(v))}
      disabled={props.disabled}
    >
      <SelectTrigger
        size="sm"
        id={props.id}
        aria-label={props['aria-label']}
        variant={props.variant}
        className={props.className ?? (props.variant === 'plain' ? undefined : 'w-full')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([value, label]) => (
          <SelectItem key={value} value={toSelect(value)}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
