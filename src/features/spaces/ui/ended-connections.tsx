'use client'

import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { ReconnectButton, type ConnectBank } from '@/features/spaces/ui/connect-bank'
import { Button, SettingsGroup, SettingsItem } from '@cbrl/design'
import { useState } from 'react'

/**
 * Connections whose sharing the user ended and that feed no account in sight
 * (one that does keeps its card): a normal thing to do, so no alert, just
 * folded away at the end of the list. One that syncs again goes back up
 * by itself (its status is read on every sync).
 */
export function EndedConnections({
  connections,
  connectBank,
}: {
  connections: readonly { itemId: string; name: string }[]
  /** "Reconectar"; null where it is not offered. */
  connectBank: ConnectBank | null
}) {
  const [open, setOpen] = useState(false)
  if (connections.length === 0) return null
  return (
    <SettingsGroup
      title="Conexões encerradas"
      listLabel={open ? 'Conexões encerradas' : undefined}
      action={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-label={open ? 'Esconder encerradas' : `Mostrar encerradas (${connections.length})`}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Esconder' : `Mostrar (${connections.length})`}
        </Button>
      }
    >
      {open &&
        connections.map((c) => (
          <SettingsItem
            key={c.itemId}
            as="li"
            leading={<BankLogo name={c.name} />}
            label={c.name}
            description="Compartilhamento encerrado. As transações continuam no Fluxi."
          >
            {connectBank !== null && <ReconnectButton bank={connectBank} name={c.name} />}
          </SettingsItem>
        ))}
    </SettingsGroup>
  )
}
