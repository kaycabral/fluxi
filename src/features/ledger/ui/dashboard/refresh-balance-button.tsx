'use client'

import { refreshBankBalancesAction } from '@/features/bank-feed/adapters/actions/refresh'
import { Button, cn } from '@cbrl/design'
import { RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { toast } from 'sonner'

/** How often the page re-reads the banks while a refresh runs, and for how long at most. */
const POLL_MS = 10_000
const GIVE_UP_MS = 180_000

/**
 * "Atualizar saldo de hoje": asks the bank sync to run now. The database
 * decides whether it may (`request_bank_refresh`); the button only mirrors
 * that: spinning while the sync runs (until the banks' last check moves past
 * the request), disabled until `availableAt`.
 */
export function RefreshBalanceButton({
  availableAt: initialAvailableAt,
  checkedAt,
}: {
  /** ISO time the next refresh is allowed; null = now. */
  availableAt: string | null
  /** Oldest last check of the connected banks (ISO), as the label beside shows it. */
  checkedAt: string | null
}) {
  const router = useRouter()
  const [availableAt, setAvailableAt] = useState(initialAvailableAt)
  const [requestedAt, setRequestedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [pending, start] = useTransition()

  const done = requestedAt !== null && checkedAt !== null && Date.parse(checkedAt) >= requestedAt
  const syncing = pending || (requestedAt !== null && !done)
  const cooling = availableAt !== null && Date.parse(availableAt) > now

  // Re-enable once the cooldown is over.
  useEffect(() => {
    if (availableAt === null) return
    const wait = Date.parse(availableAt) - Date.now()
    if (wait <= 0) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(wait + 500, 2 ** 31 - 1))
    return () => clearTimeout(timer)
  }, [availableAt])

  // While the sync runs, re-read the page until the banks were checked again.
  useEffect(() => {
    if (requestedAt === null || done) return
    const poll = setInterval(() => router.refresh(), POLL_MS)
    const stop = setTimeout(() => {
      setRequestedAt(null)
      router.refresh()
    }, GIVE_UP_MS)
    return () => {
      clearInterval(poll)
      clearTimeout(stop)
    }
  }, [requestedAt, done, router])

  const refresh = () =>
    start(async () => {
      const startedAt = Date.now()
      const result = await refreshBankBalancesAction()
      setAvailableAt(result.availableAt)
      setNow(Date.now())
      if (result.ok) setRequestedAt(startedAt)
      else toast.error(result.error)
    })

  const label = syncing ? 'Atualizando saldo de hoje' : 'Atualizar saldo de hoje'
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      aria-busy={syncing}
      disabled={syncing || cooling}
      onClick={refresh}
      className="text-muted-foreground"
    >
      <RefreshCw className={cn(syncing && 'animate-spin motion-reduce:animate-none')} aria-hidden />
    </Button>
  )
}
