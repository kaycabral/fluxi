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
const FAILED = 'Não deu para buscar as novidades dos bancos. Tente de novo daqui a pouco.'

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

function announce(result: RefreshState): void {
  if (result.state === 'failed') toast.error(result.error)
  if (result.state !== 'done') return
  if (result.created > 0) {
    toast.success(
      result.created === 1 ? '1 lançamento novo' : `${result.created} lançamentos novos`,
    )
    return
  }
  toast.info('Nada novo nos bancos', {
    description: (
      <ul>
        {result.banks.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    ),
  })
}

/**
 * "Buscar novidades dos bancos": syncs now what Pluggy already has. It cannot
 * make a bank update (Meu Pluggy does it once a day), so the end always says
 * what came: the new entries, or when each bank updates.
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
      announce(result)
      router.refresh()
    } catch {
      toast.error(FAILED)
    } finally {
      setSyncing(false)
    }
  }

  const label = syncing ? 'Buscando novidades dos bancos' : 'Buscar novidades dos bancos'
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
