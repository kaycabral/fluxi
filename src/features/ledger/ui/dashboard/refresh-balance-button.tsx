'use client'

import {
  bankRefreshResultAction,
  startBankRefreshAction,
  type RefreshState,
} from '@/features/bank-feed/adapters/actions/refresh'
import { Button, cn } from '@cbrl/design'
import { RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

const POLL_MS = 2_000
const FAILED = 'Não deu para sincronizar os bancos. Tente de novo daqui a pouco.'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Follows a run to its end (the database ends one nobody answers); null when `gone`. */
async function follow(runId: string, gone: () => boolean): Promise<RefreshState | null> {
  for (;;) {
    await sleep(POLL_MS)
    if (gone()) return null
    const result = await bankRefreshResultAction(runId)
    if (result.state !== 'running') return result
  }
}

/**
 * "Sincronizar bancos": the hourly sync, now. The end shows in the time beside
 * it, new entries or not; only a failure interrupts. It reads what Pluggy
 * already has and cannot make a bank update (Meu Pluggy does it once a day).
 */
export function RefreshBalanceButton() {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])

  const refresh = async () => {
    setSyncing(true)
    try {
      const started = await startBankRefreshAction()
      if (!started.ok) {
        toast.error(started.error)
        return
      }
      const result = await follow(started.runId, () => gone.current)
      if (result === null) return
      if (result.state === 'failed') toast.error(result.error)
      router.refresh()
    } catch {
      toast.error(FAILED)
    } finally {
      setSyncing(false)
    }
  }

  const label = syncing ? 'Sincronizando bancos' : 'Sincronizar bancos'
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      aria-busy={syncing}
      disabled={syncing}
      onClick={() => void refresh()}
      className="text-muted-foreground"
    >
      <RefreshCw className={cn(syncing && 'animate-spin motion-reduce:animate-none')} aria-hidden />
    </Button>
  )
}
