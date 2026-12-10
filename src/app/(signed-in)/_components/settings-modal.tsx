'use client'

import { deleteAccountAction } from '@/features/account/adapters/actions/account'
import { loadAccountsAction, type AccountsData } from '@/features/ledger/adapters/actions/accounts'
import { loadRulesAction } from '@/features/ledger/adapters/actions/categorize'
import type { CategorizationRule } from '@/features/ledger/core/similar'
import { AccountsSettings } from '@/features/ledger/ui/accounts-settings'
import { useAction } from '@/features/ledger/ui/budget/shared'
import { RulesSettings } from '@/features/ledger/ui/rules-settings'
import {
  loadConnectionsAction,
  switchSpaceAction,
  type ConnectionsData,
} from '@/features/spaces/adapters/actions/spaces'
import { switcherSpaces, type Space } from '@/features/spaces/core/space'
import { BankConnections } from '@/features/spaces/ui/bank-connections'
import { SpaceDialog } from '@/features/spaces/ui/space-account-menu'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { SpaceSettings } from '@/features/spaces/ui/space-settings'
import { useSignOut } from '@/hooks/use-sign-out'
import {
  AccountSettings,
  Button,
  GroupedList,
  GroupedListItem,
  PullToRefresh,
  SettingsDialog,
  SettingsGroup,
  SettingsItem,
  Skeleton,
  ThemeSetting,
  openHashSection,
  useHashSection,
  type SettingsAccount,
} from '@cbrl/design'
import {
  ArrowLeftRight,
  CircleUser,
  Landmark,
  Layers,
  Link2,
  Palette,
  Plus,
  Wand2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * The settings live in a modal over the painel (`SettingsDialog`), addressed by
 * the URL fragment `#configuracoes/<section>` (`useHashSection`): the user menu
 * sets it, closing clears it, and `/painel/configuracoes` (or the old `/painel/conexoes`)
 * redirects to `/painel#configuracoes/conexoes`. The fragment never reaches
 * the server, so each section loads its data through a server action.
 */
const SETTINGS_HASH = 'configuracoes'

const SECTIONS = [
  {
    key: 'conta',
    label: 'Conta',
    // Phones: "Perfil", as in the Claude app.
    mobileLabel: 'Perfil',
    icon: CircleUser,
    group: 'conta',
    keywords: ['perfil', 'nome', 'e-mail', 'email', 'sair', 'sessão', 'aparelhos', 'logout'],
  },
  {
    // Phones: reached from the space card on top (not listed in the home),
    // as Oilio's business/unit switcher.
    key: 'espacos',
    label: 'Trocar de espaço',
    icon: ArrowLeftRight,
    group: 'conta',
    homeHidden: true,
    keywords: ['espaço', 'trocar', 'empresa', 'pessoal', 'novo espaço'],
  },
  {
    key: 'aparencia',
    label: 'Aparência',
    icon: Palette,
    group: 'app',
    keywords: ['geral', 'tema', 'modo', 'claro', 'escuro', 'sistema', 'cores'],
  },
  {
    key: 'espaco',
    group: 'fluxi',
    label: 'Espaço',
    icon: Layers,
    keywords: ['nome', 'ícone', 'icone', 'espaço', 'renomear'],
    description:
      'O nome e o ícone deste espaço. As contas, transações e o orçamento continuam os mesmos.',
  },
  {
    key: 'contas',
    group: 'fluxi',
    label: 'Contas bancárias',
    icon: Landmark,
    keywords: ['saldo', 'banco', 'renomear', 'arquivar', 'cartão'],
    description:
      'As contas deste espaço por banco, com o saldo de hoje. Renomeie ou arquive as que não usa mais.',
  },
  {
    key: 'conexoes',
    group: 'fluxi',
    label: 'Conexões',
    icon: Link2,
    keywords: ['banco', 'open finance', 'sincronizar', 'espaço', 'conectar'],
    description:
      'Escolha em qual espaço entram os dados de cada conexão; as contas do banco com movimento entram no Fluxi sozinhas. Sem espaço, a conexão não é sincronizada.',
  },
  {
    key: 'regras',
    group: 'fluxi',
    label: 'Regras',
    icon: Wand2,
    keywords: ['categoria', 'categorizar', 'classificar', 'automático', 'grupo'],
    description:
      'Transações novas do banco com essa descrição e valor na faixa ganham a categoria e o grupo sozinhos. Nunca mudam o que você já classificou.',
  },
] as const

type SectionKey = (typeof SECTIONS)[number]['key']
/** Sections drawn from what the client already has (no server load). */
type LocalKey = Extract<SectionKey, 'aparencia' | 'conta' | 'espaco' | 'espacos'>
type LoadedKey = Exclude<SectionKey, LocalKey>
const isLocal = (key: SectionKey): key is LocalKey =>
  key === 'aparencia' || key === 'conta' || key === 'espaco' || key === 'espacos'

const SECTION_KEYS: readonly SectionKey[] = SECTIONS.map((s) => s.key)

export const settingsHash = (section: SectionKey) => `#${SETTINGS_HASH}/${section}`

/** Opens the settings on a section from code (works even if the hash is already there). */
export const openSettings = (section: SectionKey) => openHashSection(SETTINGS_HASH, section)

type Read<T> = { ok: true; data: T } | { ok: false; error: string }
type Loaded =
  | { key: 'conexoes'; read: Read<ConnectionsData> }
  | { key: 'contas'; read: Read<AccountsData> }
  | { key: 'regras'; read: Read<CategorizationRule[]> }

async function loadSection(key: LoadedKey): Promise<Loaded> {
  if (key === 'contas') {
    const read = await loadAccountsAction().catch(() => ({
      ok: false as const,
      error: 'Não foi possível carregar as contas.',
    }))
    return { key, read }
  }
  if (key === 'regras') {
    const read = await loadRulesAction().catch(() => ({
      ok: false as const,
      error: 'Não foi possível carregar as regras.',
    }))
    return { key, read }
  }
  const read = await loadConnectionsAction().catch(() => ({
    ok: false as const,
    error: 'Não foi possível carregar as conexões.',
  }))
  return { key, read }
}

function Failed({ error, reload }: { error: string; reload: () => void }) {
  return (
    <div className="grid justify-items-start gap-2 text-sm">
      <p>{error}</p>
      <Button variant="outline" size="sm" onClick={reload}>
        Tentar de novo
      </Button>
    </div>
  )
}

function SectionBody({ loaded, reload }: { loaded: Loaded; reload: () => void }) {
  if (!loaded.read.ok) return <Failed error={loaded.read.error} reload={reload} />
  if (loaded.key === 'contas') {
    return <AccountsSettings data={loaded.read.data} onChanged={reload} />
  }
  if (loaded.key === 'regras') {
    return <RulesSettings rules={loaded.read.data} onChanged={reload} />
  }
  return <ConnectionsSection data={loaded.read.data} reload={reload} />
}

function ConnectionsSection({ data, reload }: { data: ConnectionsData; reload: () => void }) {
  return (
    <BankConnections
      connections={data.connections}
      spaces={data.spaces}
      accounts={data.accounts}
      onChanged={reload}
    />
  )
}

function AppearanceSection() {
  return (
    <SettingsGroup title="Geral">
      <SettingsItem label="Tema">
        <ThemeSetting />
      </SettingsItem>
    </SettingsGroup>
  )
}

function AccountSection({ account }: { account: SettingsAccount }) {
  const signOut = useSignOut()
  return (
    <AccountSettings
      account={account}
      onDeleteAccount={async () => {
        const result = await deleteAccountAction()
        // The server already dropped the session; clear the browser's and go home.
        if (result.ok) await signOut()
        return result
      }}
    />
  )
}

function LoadedSection({ loaded, reload }: { loaded: Loaded | null; reload: () => Promise<void> }) {
  if (loaded !== null) {
    return (
      // Phones: pull down to read the section again (bank sync status, balances).
      <PullToRefresh onRefresh={reload}>
        <SectionBody loaded={loaded} reload={() => void reload()} />
      </PullToRefresh>
    )
  }
  return (
    <div className="flex flex-col gap-4" aria-label="Carregando">
      <Skeleton className="h-4 w-full max-w-md" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

/**
 * Phones: the space switcher inside Configurações (the drawer's account card
 * opens the settings, not a menu), as Oilio's business/unit switcher.
 */
function SpacesSection({
  spaces,
  pending,
  onSelect,
  onAdd,
}: {
  spaces: { current: Space; all: readonly Space[] } | null
  pending: boolean
  onSelect: (space: Space) => void
  onAdd: () => void
}) {
  if (spaces === null) {
    return <p className="text-muted-foreground text-sm">Não foi possível carregar os espaços.</p>
  }
  return (
    <GroupedList title="Espaços">
      {switcherSpaces(spaces.all).map((s) => {
        const current = s.id === spaces.current.id
        return (
          <GroupedListItem
            key={s.id}
            icon={<SpaceIcon icon={s.icon} />}
            aria-current={current || undefined}
            accessory={current ? 'check' : undefined}
            disabled={pending}
            onClick={() => onSelect(s)}
          >
            {s.name}
          </GroupedListItem>
        )
      })}
      <GroupedListItem icon={<Plus />} className="text-info" onClick={onAdd}>
        Novo espaço
      </GroupedListItem>
    </GroupedList>
  )
}

function LocalSection({
  section,
  account,
  space,
}: {
  section: Exclude<LocalKey, 'espacos'>
  account: SettingsAccount
  space: Space | null
}) {
  if (section === 'aparencia') return <AppearanceSection />
  if (section === 'espaco') {
    // Keyed by id only: the refresh after a save must not remount the form
    // (a pending icon save would be lost), only a switch of space resets it.
    return space === null ? (
      <p className="text-muted-foreground text-sm">Não foi possível carregar o espaço.</p>
    ) : (
      <SpaceSettings key={space.id} space={space} />
    )
  }
  return <AccountSection account={account} />
}

export function SettingsModal({
  account,
  space = null,
  spaces = null,
  onSignOut,
}: {
  account: SettingsAccount
  /** The current space (Configurações → Espaço); null when it could not be read. */
  space?: Space | null
  /** Phones: the space card on top of the settings and its switcher (Oilio). */
  spaces?: { current: Space; all: readonly Space[] } | null
  /** Phones: "Sair" at the end of the settings. */
  onSignOut?: () => void
}) {
  const [pending, run] = useAction()
  const [creating, setCreating] = useState(false)
  const { section: key, open, close } = useHashSection(SETTINGS_HASH, SECTION_KEYS)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const requestId = useRef(0)

  const load = useCallback(async () => {
    if (key === null || isLocal(key)) return
    const id = ++requestId.current
    const result = await loadSection(key)
    if (id === requestId.current) setLoaded(result)
  }, [key])

  useEffect(() => {
    requestId.current++
    setLoaded(null)
    void load()
  }, [key, load])

  if (key === null) return null

  return (
    <>
      <SettingsDialog
        open
        // The dialog is only rendered open, so any change of it is a close.
        onOpenChange={close}
        sections={SECTIONS}
        value={key}
        onValueChange={open}
        appearance="aparencia"
        // Phones: the app's own sections sit under "App", as in the Claude app.
        groupLabels={{ conta: 'Conta', fluxi: 'App' }}
        account={{
          name: account.name,
          secondary: account.email,
          avatarUrl: account.avatarUrl,
          section: 'conta',
        }}
        context={
          spaces === null
            ? undefined
            : {
                name: spaces.current.name,
                secondary: spaces.current.kind === 'personal' ? 'Espaço pessoal' : 'Empresa',
                shape: 'square',
                colorSeed: spaces.current.id,
                section: 'espacos',
              }
        }
        signOut={onSignOut ? { onSelect: onSignOut } : undefined}
      >
        {key === 'espacos' && (
          <SpacesSection
            spaces={spaces}
            pending={pending}
            // Closing once the switch lands says the change was applied.
            onSelect={(s) => {
              if (spaces !== null && s.id !== spaces.current.id)
                run(() => switchSpaceAction(s.id), undefined, close)
            }}
            onAdd={() => setCreating(true)}
          />
        )}
        {key !== 'espacos' && isLocal(key) && (
          <LocalSection section={key} account={account} space={space} />
        )}
        {!isLocal(key) && <LoadedSection loaded={loaded} reload={load} />}
      </SettingsDialog>
      {/* Outside the sheet: its phone home list does not render the children. */}
      <SpaceDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}
