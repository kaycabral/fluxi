'use client'

import { useAction } from '@/features/ledger/ui/budget/shared'
import { createSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import { DEFAULT_SPACE_ICON, type SpaceIconKey } from '@/features/spaces/core/space'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { SpaceIconPicker } from '@/features/spaces/ui/space-settings'
import {
  SpaceMenuItems,
  useSwitchSpace,
  type SpaceChoice,
} from '@/features/spaces/ui/space-switcher'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  CreateDialog,
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
  initials,
  Input,
  SidebarMenuButton,
  UserMenu,
} from '@cbrl/design'
import { ChevronsUpDown } from 'lucide-react'
import { useState } from 'react'

/** Who is signed in, as the account menu shows it. */
export type MenuAccount = { name: string | null; email: string | null; avatarUrl: string | null }

type AccountMenuProps = {
  account: MenuAccount
  /** The account actions (settings, sign-out). */
  children: React.ReactNode
}

/**
 * The one menu at the bottom of the sidebar, as Oilio's: the design system's
 * `UserMenu` opened by the current space (its icon and name over who is signed
 * in), with the spaces to switch to, "Novo espaço" and the account actions.
 * Editing and archiving the space live in Configurações → Espaço. Without
 * `spaces` (backend unavailable) only the account part is shown.
 */
export function SpaceAccountMenu({
  spaces,
  ...props
}: AccountMenuProps & { spaces: SpaceChoice | null }) {
  return spaces === null ? (
    <AccountMenu
      {...props}
      label="Conta"
      title="Conta"
      picture={<AccountAvatar account={props.account} />}
    />
  ) : (
    <SpacesMenu {...props} spaces={spaces} />
  )
}

function SpacesMenu({ spaces, children, ...props }: AccountMenuProps & { spaces: SpaceChoice }) {
  const [creating, setCreating] = useState(false)
  const { pending, select } = useSwitchSpace(spaces)
  const { current } = spaces
  return (
    <>
      <AccountMenu
        {...props}
        label={`Espaço: ${current.name}. Trocar de espaço e abrir a conta`}
        title={current.name}
        picture={
          <span className="bg-sidebar-accent flex size-8 shrink-0 items-center justify-center rounded-md">
            <SpaceIcon icon={current.icon} labelled />
          </span>
        }
        disabled={pending}
      >
        <SpaceMenuItems
          spaces={spaces}
          pending={pending}
          onSelect={select}
          onCreate={() => setCreating(true)}
        />
        {children}
      </AccountMenu>
      <SpaceDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}

function AccountMenu({
  account,
  label,
  title,
  picture,
  disabled,
  children,
}: AccountMenuProps & {
  label: string
  title: string
  picture: React.ReactNode
  disabled?: boolean
}) {
  return (
    <UserMenu
      name={account.name}
      secondary={account.email}
      avatarUrl={account.avatarUrl}
      align="start"
      trigger={
        <SidebarMenuButton size="lg" disabled={disabled} aria-label={label}>
          {picture}
          <span className="flex min-w-0 flex-1 flex-col text-left">
            <span className="text-ui truncate font-medium">{title}</span>
            <span className="text-muted-foreground truncate text-xs">
              {account.name ?? account.email ?? 'Fluxi'}
            </span>
          </span>
          <ChevronsUpDown aria-hidden className="text-muted-foreground ml-auto" />
        </SidebarMenuButton>
      }
    >
      {children}
    </UserMenu>
  )
}

function AccountAvatar({ account }: { account: MenuAccount }) {
  return (
    <Avatar size="default" className="rounded-md">
      {account.avatarUrl ? (
        <AvatarImage src={account.avatarUrl} alt={account.name ?? account.email ?? ''} />
      ) : null}
      <AvatarFallback className="rounded-md">
        {initials(account.name, account.email)}
      </AvatarFallback>
    </Avatar>
  )
}

/**
 * "Novo espaço": a name chosen freely and an icon. A space is a separate
 * ledger (its own accounts, transactions and budget).
 */
export function SpaceDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<SpaceIconKey>(DEFAULT_SPACE_ICON)
  const [pending, run] = useAction()
  const submit = () =>
    run(
      () => createSpaceAction({ name, icon }),
      'Espaço criado.',
      () => {
        setName('')
        setIcon(DEFAULT_SPACE_ICON)
        onOpenChange(false)
      },
    )
  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Novo espaço"
      description="Um espaço é um controle separado, com contas, transações e orçamento próprios. Nada dele se soma aos outros espaços."
      submitLabel="Criar espaço"
      canSubmit={name.trim() !== ''}
      pending={pending}
      onSubmit={submit}
    >
      <Field>
        <FieldLabel htmlFor="space-name">Nome</FieldLabel>
        <Input
          id="space-name"
          value={name}
          maxLength={40}
          placeholder="Ex.: Casa, Viagem, Reforma"
          onChange={(e) => setName(e.target.value)}
          required
        />
      </Field>
      <FieldSet className="gap-0">
        <FieldLegend variant="label">Ícone</FieldLegend>
        <SpaceIconPicker value={icon} onChange={setIcon} />
      </FieldSet>
    </CreateDialog>
  )
}
