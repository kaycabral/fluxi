'use client'

import { SettingsSkeleton } from '@/app/(signed-in)/_components/skeletons/settings-skeleton'
import { deleteAccountAction } from '@/features/account/adapters/actions/account'
import { loadAgentsAction, type AgentsData } from '@/features/agents/adapters/actions/agents'
import { AgentsSettings } from '@/features/agents/ui/agents-settings'
import { loadRulesAction } from '@/features/ledger/adapters/actions/categorize'
import type { CategorizationRule } from '@/features/ledger/core/similar'
import { RulesSettings } from '@/features/ledger/ui/rules-settings'
import {
  loadConnectionsAction,
  type ConnectionsData,
} from '@/features/spaces/adapters/actions/spaces'
import type { Space } from '@/features/spaces/core/space'
import type { ConnectBank } from '@/features/spaces/ui/connect-bank'
import { ConnectionsSettings } from '@/features/spaces/ui/connections-settings'
import { SpaceDialog } from '@/features/spaces/ui/space-account-menu'
import { SpaceSettings } from '@/features/spaces/ui/space-settings'
import { SpaceSwitcherList, type SpaceChoice } from '@/features/spaces/ui/space-switcher'
import { useConnectBank } from '@/features/spaces/ui/use-connect-bank'
import { useSignOut } from '@/hooks/use-sign-out'
import {
  AccountSettings,
  Button,
  SettingsDialog,
  SettingsGroup,
  SettingsItem,
  ThemeSetting,
  openHashSection,
  useHashSection,
  useIsMobile,
  type SettingsAccount,
} from '@cbrl/design'
import { ArrowLeftRight, Bot, CircleUser, Landmark, Layers, Palette, Wand2 } from 'lucide-react'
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
    // Phones only ({@link DESKTOP_SECTIONS}): reached from the space card on
    // top (not listed in the home), as Oilio's business/unit switcher.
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
  },
  {
    key: 'conexoes',
    group: 'fluxi',
    label: 'Conexões e contas',
    icon: Landmark,
    keywords: [
      'banco',
      'open finance',
      'sincronizar',
      'espaço',
      'conectar',
      'saldo',
      'renomear',
      'juntar',
      'arquivar',
      'cartão',
    ],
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
  {
    key: 'agentes',
    group: 'fluxi',
    label: 'Agentes de IA',
    icon: Bot,
    keywords: ['claude', 'mcp', 'agente', 'ia', 'conectar'],
  },
] as const

/** Larger screens switch spaces in the account menu, never in the settings (Oilio). */
const sectionsFor = (phone: boolean) => SECTIONS.filter((s) => phone || s.key !== 'espacos')

type SectionKey = (typeof SECTIONS)[number]['key']
/** Sections drawn from what the client already has (no server load). */
type LocalKey = Extract<SectionKey, 'aparencia' | 'conta' | 'espaco' | 'espacos'>
type LoadedKey = Exclude<SectionKey, LocalKey>
const isLocal = (key: SectionKey): key is LocalKey =>
  key !== 'conexoes' && key !== 'regras' && key !== 'agentes'

/** `contas` had a section of its own: its links open the one it moved into. */
const OLD_ACCOUNTS = 'contas'
type HashKey = SectionKey | typeof OLD_ACCOUNTS
const SECTION_KEYS: readonly HashKey[] = [...SECTIONS.map((s) => s.key), OLD_ACCOUNTS]
const DESKTOP_KEYS = SECTION_KEYS.filter((key) => key !== 'espacos')

export const settingsHash = (section: SectionKey) => `#${SETTINGS_HASH}/${section}`

/** Opens the settings on a section from code (works even if the hash is already there). */
export const openSettings = (section: SectionKey) => openHashSection(SETTINGS_HASH, section)

type Read<T> = { ok: true; data: T } | { ok: false; error: string }
type Loaded =
  | { key: 'conexoes'; read: Read<ConnectionsData> }
  | { key: 'regras'; read: Read<CategorizationRule[]> }
  | { key: 'agentes'; read: Read<AgentsData> }

async function loadSection(key: LoadedKey): Promise<Loaded> {
  if (key === 'regras') {
    const read = await loadRulesAction().catch(() => ({
      ok: false as const,
      error: 'Não foi possível carregar as regras.',
    }))
    return { key, read }
  }
  if (key === 'agentes') {
    const read = await loadAgentsAction().catch(() => ({
      ok: false as const,
      error: 'Não foi possível carregar os agentes.',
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

type SectionProps<T> = { loaded: T; reload: () => Promise<void>; connectBank: ConnectBank }

function SectionBody({ loaded, reload: read, connectBank }: SectionProps<Loaded>) {
  const reload = () => void read()
  if (!loaded.read.ok) return <Failed error={loaded.read.error} reload={reload} />
  if (loaded.key === 'regras') {
    return <RulesSettings rules={loaded.read.data} onChanged={reload} />
  }
  if (loaded.key === 'agentes') {
    return <AgentsSettings data={loaded.read.data} onChanged={reload} />
  }
  return <ConnectionsSection data={loaded.read.data} reload={reload} connectBank={connectBank} />
}

function ConnectionsSection({
  data,
  reload,
  connectBank,
}: {
  data: ConnectionsData
  reload: () => void
  connectBank: ConnectBank
}) {
  return (
    <ConnectionsSettings
      connections={data.connections}
      spaces={data.spaces}
      banks={data.banks}
      accounts={data.accounts}
      access={data.access}
      connectBank={connectBank}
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

function LoadedSection({
  section,
  loaded,
  reload,
  connectBank,
}: SectionProps<Loaded | null> & { section: LoadedKey }) {
  if (loaded === null) return <SettingsSkeleton section={section} />
  return <SectionBody loaded={loaded} reload={reload} connectBank={connectBank} />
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
  spaces?: SpaceChoice | null
  /** Phones: "Sair" at the end of the settings. */
  onSignOut?: () => void
}) {
  const [creating, setCreating] = useState(false)
  const switchesHere = useIsMobile() && spaces !== null
  const { section, open, close } = useHashSection(
    SETTINGS_HASH,
    switchesHere ? SECTION_KEYS : DESKTOP_KEYS,
  )
  const key = section === OLD_ACCOUNTS ? 'conexoes' : section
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

  // The section open when the bank arrives, not the one it was asked from.
  const latestLoad = useRef(load)
  useEffect(() => {
    latestLoad.current = load
  }, [load])
  // Lives here, not in the section: the settings close while Pluggy's window is open.
  const { connect, starting } = useConnectBank({
    onOpen: close,
    onClose: () => openSettings('conexoes'),
    onArrived: () => void latestLoad.current(),
  })

  if (key === null) return null

  return (
    <>
      <SettingsDialog
        open
        // The dialog is only rendered open, so any change of it is a close.
        onOpenChange={close}
        sections={sectionsFor(switchesHere)}
        value={key}
        onValueChange={open}
        appearance="aparencia"
        // Phones: the app's own sections sit under "App", as in the Claude app.
        groupLabels={{ conta: 'Conta', fluxi: 'App' }}
        account={{
          name: account.name,
          secondary: account.email,
          avatarUrl: account.avatarUrl,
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
        {key === 'espacos' && spaces !== null && (
          <SpaceSwitcherList
            spaces={spaces}
            onSwitched={close}
            onCreate={() => setCreating(true)}
          />
        )}
        {key !== 'espacos' && isLocal(key) && (
          <LocalSection section={key} account={account} space={space} />
        )}
        {!isLocal(key) && (
          <LoadedSection
            section={key}
            loaded={loaded}
            reload={load}
            connectBank={{ connect: () => void connect(), busy: starting }}
          />
        )}
      </SettingsDialog>
      {/* Outside the sheet: its phone home list does not render the children. */}
      <SpaceDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}
