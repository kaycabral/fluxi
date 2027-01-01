'use client'

import {
  ButtonSkeleton,
  SKELETON_ROOT,
  TextSkeleton,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import { Button, SettingsGroup, SettingsItem, Skeleton } from '@cbrl/design'
import { MoreHorizontal, Trash2 } from 'lucide-react'

/** Accounts of each bank drawn. */
const BANKS = [2, 1, 2] as const

/** "Conexões e contas" loading: each bank over its accounts (`ConnectionCard`, `AccountRow`). */
function ConnectionsSkeleton() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <SettingsGroup
        title={<VisualText text="Bancos" />}
        action={<ButtonSkeleton variant="outline" size="sm" label="Adicionar" />}
        className="max-md:hidden"
      />
      {BANKS.map((accounts, bank) => (
        <div key={bank} className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <SettingsGroup
            title={
              <span className="flex min-w-0 items-center gap-3 max-md:-ml-2">
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <span className="grid min-w-0 gap-0.5">
                  <span className="text-sm font-medium max-md:text-base">
                    <TextSkeleton sample="Nome do banco" />
                  </span>
                  <span className="text-sm font-normal">
                    <TextSkeleton sample="0 contas" />
                  </span>
                </span>
              </span>
            }
          />
          <SettingsGroup>
            {Array.from({ length: accounts }, (_, row) => (
              <SettingsItem
                key={row}
                label={<TextSkeleton sample="Conta corrente ••0000" />}
                description={<TextSkeleton sample="Saldo R$ 0.000,00" />}
              >
                <Button variant="ghost" size="icon-sm" disabled tabIndex={-1}>
                  <MoreHorizontal />
                </Button>
              </SettingsItem>
            ))}
          </SettingsGroup>
        </div>
      ))}
    </div>
  )
}

/** "Regras" loading. */
function RulesSkeleton() {
  return (
    <SettingsGroup title={<VisualText text="Regras" />}>
      {[0, 1, 2].map((row) => (
        <SettingsItem
          key={row}
          label={<TextSkeleton sample="“nome da loja”" />}
          description={<TextSkeleton sample="Qualquer valor → Categoria" />}
        >
          <Button variant="ghost" size="icon-sm" disabled tabIndex={-1}>
            <Trash2 />
          </Button>
        </SettingsItem>
      ))}
    </SettingsGroup>
  )
}

/** "Agentes de IA" loading: connecting Claude (`AgentsSettings`). */
function AgentsSkeleton() {
  return (
    <SettingsGroup>
      <SettingsItem
        label={<VisualText text="Claude" />}
        description={<TextSkeleton sample="Conectado uma vez, vale no celular e no computador." />}
      >
        <ButtonSkeleton variant="outline" size="sm" label="Conectar" />
      </SettingsItem>
    </SettingsGroup>
  )
}

const SKELETONS = {
  conexoes: ConnectionsSkeleton,
  regras: RulesSkeleton,
  agentes: AgentsSkeleton,
}

/** A section of the settings that reads its data, loading. */
export function SettingsSkeleton({ section }: { section: keyof typeof SKELETONS }) {
  const Section = SKELETONS[section]
  return (
    <div role="status" aria-label="Carregando">
      <div {...SKELETON_ROOT}>
        <Section />
      </div>
    </div>
  )
}
