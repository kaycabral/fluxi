'use client'

import { useTimeZone } from '@/components/time-zone'
import {
  lastUpdateLabel,
  oldestUpdate,
  worstHealth,
  type ConnectionHealth,
} from '@/features/bank-feed/core/health'
import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { HealthDot } from '@/features/bank-feed/ui/connection-health-dot'
import type { BankBalance } from '@/features/ledger/core/dashboard'
import {
  AvatarGroup,
  cn,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@cbrl/design'
import type { ReactNode } from 'react'
import { Money } from '../money'

/** Avatars shown before the "+N" overflow. */
export const MAX_BANK_AVATARS = 4

/**
 * The banks behind "Saldo hoje": overlapping avatars (official logo, or initials
 * in the same deterministic color as Conexões), "+N" past `MAX_BANK_AVATARS`; hovering or
 * focusing lists each bank's balance, highest first (`banks` comes sorted), with
 * the connection's health dot next to connected banks. With connected banks,
 * a label beside them says when they were last synced, whether or not anything
 * came (the banks' own time is in its title), tinted when one needs attention.
 */
export function BankAvatars({
  banks,
  health = {},
  today,
  refresh,
}: {
  banks: readonly BankBalance[]
  /** Renders the refresh control beside the last-update label (connected banks only). */
  refresh?: ReactNode
  /** Connection health by bank id: connected banks show a dot, manual ones none. */
  health?: Readonly<Record<string, ConnectionHealth>>
  /** `YYYY-MM-DD` of the viewer, for "hoje"/"ontem" in the last-update label. */
  today: string
}) {
  const connected = banks.flatMap((bank) => health[bank.bankId] ?? [])
  const worst = worstHealth(connected)
  const updatedAt = oldestUpdate(connected.map((h) => h.updatedAt))
  const timeZone = useTimeZone()
  const checkedAt = oldestUpdate(connected.map((h) => h.checkedAt))
  const when = (at: string) => lastUpdateLabel(at, today, timeZone)
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <BankList banks={banks} health={health} />
      {connected.length > 0 && (
        <span
          title={
            updatedAt === null
              ? undefined
              : `Dados enviados pelos bancos: ${when(updatedAt)}. Cada banco envia os seus uma vez por dia.`
          }
          className={cn(
            'text-muted-foreground text-xs',
            worst?.level === 'warn' && 'text-warning-muted-foreground',
            worst?.level === 'error' && 'text-destructive',
          )}
        >
          {checkedAt === null ? 'Aguardando a 1ª sincronização' : `Sincronizado ${when(checkedAt)}`}
        </span>
      )}
      {connected.length > 0 && refresh}
    </span>
  )
}

function BankList({
  banks,
  health,
}: {
  banks: readonly BankBalance[]
  health: Readonly<Record<string, ConnectionHealth>>
}) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Saldo por banco: ${banks.map((b) => b.name).join(', ')}`}
            className="focus-visible:ring-ring inline-flex w-fit cursor-default rounded-full outline-none focus-visible:ring-2"
          >
            <AvatarGroup
              max={MAX_BANK_AVATARS}
              overflowLabel={(hidden) => `Mais ${hidden} ${hidden === 1 ? 'banco' : 'bancos'}`}
            >
              {banks.map((bank) => (
                <BankLogo key={bank.bankId} name={bank.name} size="sm" />
              ))}
            </AvatarGroup>
          </button>
        </TooltipTrigger>
        <TooltipContent className="min-w-48">
          <ul aria-label="Saldo por banco" className="grid gap-1">
            {banks.map((bank) => {
              const dot = health[bank.bankId]
              return (
                <li key={bank.bankId} className="flex items-baseline justify-between gap-4">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{bank.name}</span>
                    {dot !== undefined && <HealthDot health={dot} />}
                  </span>
                  <Money cents={bank.cents} className="shrink-0" />
                </li>
              )
            })}
          </ul>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
