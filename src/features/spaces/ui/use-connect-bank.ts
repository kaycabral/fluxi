'use client'

import { MEU_PLUGGY_CONNECTOR } from '@/features/bank-feed/core/connect'
import {
  findConnectionAction,
  rememberConnectionAction,
  startConnectionAction,
  type Arrival,
} from '@/features/spaces/adapters/actions/connect-bank'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

/** How often, and for how long, the app looks for the bank just connected. */
const LOOK_EVERY_MS = 3000
const LOOKS = 30

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The connection once the sync has read it; null when it takes too long. */
async function arrivalOf(itemId: string): Promise<Arrival | null> {
  for (let look = 0; look < LOOKS; look++) {
    const arrival = await findConnectionAction(itemId).catch(() => null)
    if (arrival !== null) return arrival
    await wait(LOOK_EVERY_MS)
  }
  return null
}

/** Tells how the bank just connected is coming in, until it is in the app. */
export async function followBank(
  itemId: string,
  remember: (itemId: string) => Promise<unknown> = () => Promise.resolve(),
): Promise<void> {
  const id = toast.loading('Banco conectado. Buscando as transações…')
  await remember(itemId).catch(() => null)
  const arrival = await arrivalOf(itemId)
  if (arrival === null) {
    toast.info('O banco foi conectado. As transações chegam na próxima sincronização.', { id })
    return
  }
  const where = arrival.otherSpace === null ? '' : ` no espaço ${arrival.otherSpace}`
  toast.success(`${arrival.bank} já está no Fluxi${where}.`, { id })
}

/**
 * "Nova conexão": Pluggy's window (Meu Pluggy) over the app. A modal of ours
 * would hold the focus and the clicks, so `onOpen` puts it away and `onClose`
 * brings it back; `onArrived` runs when there is something new to read.
 */
export function useConnectBank({
  onOpen,
  onClose,
  onArrived,
}: {
  onOpen: () => void
  onClose: () => void
  onArrived: () => void
}) {
  const [starting, setStarting] = useState(false)
  const connect = useCallback(async () => {
    setStarting(true)
    try {
      const [start, { PluggyConnect }] = await Promise.all([
        startConnectionAction(),
        import('pluggy-connect-sdk'),
      ])
      if (!start.ok) {
        toast.error(start.error)
        return
      }
      onOpen()
      await new PluggyConnect({
        connectToken: start.token,
        connectorIds: [MEU_PLUGGY_CONNECTOR],
        selectedConnectorId: MEU_PLUGGY_CONNECTOR,
        language: 'pt',
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        onSuccess: ({ item }: { item: { id: string } }) => {
          void followBank(item.id, rememberConnectionAction).then(onArrived)
        },
        onClose,
      }).init()
    } catch {
      toast.error('Não foi possível abrir a janela da Pluggy. Tente de novo.')
      onClose()
    } finally {
      setStarting(false)
    }
  }, [onOpen, onClose, onArrived])
  return { connect, starting }
}
