'use client'

import { claudeLinkAction } from '@/features/agents/adapters/actions/agents'
import { Button, SettingsGroup, SettingsItem } from '@cbrl/design'
import { useEffect, useState } from 'react'

/** Where to connect Claude, asked once `wanted`; null to anyone who does not run Fluxi. */
export function useClaudeLink(wanted: boolean): string | null {
  const [link, setLink] = useState<string | null>(null)
  useEffect(() => {
    if (wanted) void claudeLinkAction().then(setLink, () => undefined)
  }, [wanted])
  return link
}

/** Configurações → Agentes de IA. */
export function ConnectClaude({ link }: { link: string }) {
  return (
    <SettingsGroup>
      <SettingsItem
        label="Claude"
        description="Abre o Claude com o Fluxi preenchido. Conectado uma vez, vale no celular e no computador."
      >
        <Button asChild variant="outline" size="sm">
          <a href={link} target="_blank" rel="noopener noreferrer">
            Conectar
          </a>
        </Button>
      </SettingsItem>
    </SettingsGroup>
  )
}
