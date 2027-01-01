'use client'

import { disconnectAgentAction, type AgentsData } from '@/features/agents/adapters/actions/agents'
import { ACCESS_LABELS } from '@/features/agents/core/access'
import { fullDate, isoDayOf } from '@/features/ledger/core/format'
import { Button, SettingsGroup, SettingsItem } from '@cbrl/design'
import { useState, useTransition } from 'react'

const dayOf = (at: string) => fullDate(isoDayOf(new Date(at)))

/** Configurações → Agentes de IA: connecting Claude, and what is already in. */
export function AgentsSettings({
  data: { claudeLink, agents },
  onChanged,
}: {
  data: AgentsData
  onChanged: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const disconnect = (clientId: string) =>
    startTransition(async () => {
      const result = await disconnectAgentAction({ clientId }).catch(() => ({
        ok: false as const,
        error: 'Não foi possível desconectar. Tente de novo.',
      }))
      if (!result.ok) return setError(result.error)
      setError(null)
      onChanged()
    })

  return (
    <>
      <SettingsGroup>
        <SettingsItem
          label="Claude"
          description="Abre o Claude com o Fluxi preenchido. Conectado uma vez, vale no celular e no computador."
        >
          <Button asChild variant="outline" size="sm">
            <a href={claudeLink} target="_blank" rel="noopener noreferrer">
              Conectar
            </a>
          </Button>
        </SettingsItem>
      </SettingsGroup>
      {agents.length > 0 && (
        <SettingsGroup title="Autorizações" listLabel="Autorizações">
          {agents.map(({ clientId, name, access, expiresAt, lastUsedAt }) => (
            <SettingsItem
              key={clientId}
              as="li"
              label={name}
              description={[
                ACCESS_LABELS[access].name,
                lastUsedAt === null ? 'Ainda não usado' : `Usado em ${dayOf(lastUsedAt)}`,
                `Vence em ${dayOf(expiresAt)}`,
              ].join(' · ')}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => disconnect(clientId)}
                aria-label={`Desconectar ${name}`}
              >
                Desconectar
              </Button>
            </SettingsItem>
          ))}
        </SettingsGroup>
      )}
      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </>
  )
}
