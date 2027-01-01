'use client'

import { formatMoney } from '@/features/ledger/core/format'
import { AccountLabel } from '@/features/ledger/ui/account-label'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SettingsItem,
  cn,
} from '@cbrl/design'
import { MoreHorizontal } from 'lucide-react'
import type * as React from 'react'

/** One entry of an account's "…". */
export type RowAction = { label: string; icon: React.ReactNode; onSelect: () => void }

/** An account under its bank: name and last digits, what it is, its balance and its "…". */
export function AccountRow({
  name,
  bank,
  hints,
  title,
  facts,
  balanceCents,
  actions,
  disabled,
}: {
  name: string
  /** Names the "…" for screen readers: two banks may have a "Conta corrente", and one bank two of them. */
  bank: string
  hints: readonly string[]
  title?: string
  facts: readonly string[]
  balanceCents: number
  actions: readonly RowAction[]
  disabled: boolean
}) {
  return (
    <SettingsItem
      as="li"
      label={<AccountLabel name={name} hints={hints} title={title} />}
      description={
        <>
          {facts.length > 0 && (
            <>
              {facts.join(' · ')}
              <br />
            </>
          )}
          Saldo{' '}
          <span className={cn(balanceCents < 0 && 'text-destructive')}>
            {formatMoney(balanceCents)}
          </span>
        </>
      }
    >
      {actions.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={['Opções de', bank, '·', name, ...hints].join(' ')}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {actions.map((action) => (
              <DropdownMenuItem key={action.label} onSelect={action.onSelect}>
                {action.icon} {action.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SettingsItem>
  )
}
