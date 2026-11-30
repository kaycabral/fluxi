'use client'

import { useAction } from '@/features/ledger/ui/budget/shared'
import {
  archiveSpaceAction,
  createSpaceAction,
  switchSpaceAction,
} from '@/features/spaces/adapters/actions/spaces'
import {
  DEFAULT_SPACE_ICON,
  switcherSpaces,
  type Space,
  type SpaceIconKey,
} from '@/features/spaces/core/space'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { SpaceIconPicker } from '@/features/spaces/ui/space-settings'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  initials,
  Input,
  Label,
  SidebarMenuButton,
  USER_MENU_WIDTH,
} from '@cbrl/design'
import { Archive, Check, ChevronsUpDown, Plus } from 'lucide-react'
import { useState } from 'react'

/** Who is signed in, as the account menu shows it. */
export type MenuAccount = { name: string | null; email: string | null; avatarUrl: string | null }

/**
 * The one menu at the bottom of the sidebar (Oilio's user-menu placement, opening
 * upward): the trigger is the current space (its icon and name) over who is
 * signed in; the menu shows the account (avatar, name, e-mail), the user's
 * spaces (switch, "Novo espaço…" and archive the current one unless it is
 * the personal one; editing it lives in Configurações → Espaço)
 * and then the account actions passed as `children` (settings, sign-out).
 * Without `spaces` (backend unavailable) only the account part is shown.
 */
export function SpaceAccountMenu({
  account,
  spaces,
  children,
}: {
  account: MenuAccount
  spaces: { current: Space; all: readonly Space[] } | null
  children: React.ReactNode
}) {
  const [creating, setCreating] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [pending, run] = useAction()
  const current = spaces?.current ?? null
  const select = (space: Space) => {
    if (space.id !== current?.id) run(() => switchSpaceAction(space.id))
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton
            size="lg"
            disabled={pending}
            aria-label={
              current === null
                ? 'Conta'
                : `Espaço: ${current.name}. Trocar de espaço e abrir a conta`
            }
            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
          >
            {current === null ? (
              <AccountAvatar account={account} />
            ) : (
              <span className="bg-sidebar-accent flex size-8 shrink-0 items-center justify-center rounded-md">
                <SpaceIcon icon={current.icon} labelled />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col text-left">
              <span className="truncate text-sm font-medium">{current?.name ?? 'Conta'}</span>
              <span className="text-muted-foreground truncate text-xs">
                {account.name ?? account.email ?? 'Fluxi'}
              </span>
            </span>
            <ChevronsUpDown aria-hidden className="text-muted-foreground ml-auto size-4" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className={USER_MENU_WIDTH}>
          <DropdownMenuLabel className="flex items-center gap-2 font-normal">
            <AccountAvatar account={account} />
            <span className="flex min-w-0 flex-col gap-0.5">
              {account.name && <span className="truncate text-sm font-medium">{account.name}</span>}
              {account.email && (
                <span className="text-muted-foreground truncate text-xs">{account.email}</span>
              )}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {spaces !== null && current !== null && (
            <>
              <SpaceItems current={current} spaces={spaces.all} onSelect={select} />
              <DropdownMenuItem variant="highlight" onSelect={() => setCreating(true)}>
                <Plus aria-hidden /> Novo espaço…
              </DropdownMenuItem>
              {current.kind !== 'personal' && (
                <DropdownMenuItem onSelect={() => setArchiving(true)}>
                  <Archive aria-hidden /> Arquivar “{current.name}”…
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
            </>
          )}
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
      <SpaceDialog open={creating} onOpenChange={setCreating} />
      {current !== null && (
        <AlertDialog open={archiving} onOpenChange={setArchiving}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Arquivar “{current.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                O espaço sai da lista e você volta para o Pessoal. Nada é apagado.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => run(() => archiveSpaceAction(current.id), 'Espaço arquivado.')}
              >
                Arquivar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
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

function SpaceItems({
  current,
  spaces,
  onSelect,
}: {
  current: Space
  spaces: readonly Space[]
  onSelect: (space: Space) => void
}) {
  return (
    <DropdownMenuGroup aria-label="Espaços">
      <DropdownMenuLabel>Espaços</DropdownMenuLabel>
      {switcherSpaces(spaces).map((space) => (
        <DropdownMenuItem key={space.id} onSelect={() => onSelect(space)}>
          <SpaceIcon icon={space.icon} labelled />
          <span className="flex-1 truncate">{space.name}</span>
          {space.id === current.id && <Check aria-label="atual" className="size-4" />}
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  )
}
/**
 * "Novo espaço…": a name chosen freely and an icon. A space is a separate
 * ledger (its own accounts, transactions and budget).
 */
function SpaceDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<SpaceIconKey>(DEFAULT_SPACE_ICON)
  const [pending, run] = useAction()
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    run(
      () => createSpaceAction({ name, icon }),
      'Espaço criado.',
      () => {
        setName('')
        setIcon(DEFAULT_SPACE_ICON)
        onOpenChange(false)
      },
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Novo espaço</DialogTitle>
            <DialogDescription>
              Um espaço é um controle separado, com contas, transações e orçamento próprios. Nada
              dele se soma aos outros espaços.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="space-name">Nome</Label>
            <Input
              id="space-name"
              value={name}
              maxLength={40}
              placeholder="Ex.: Casa, Loja, Freela"
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Ícone</legend>
            <SpaceIconPicker value={icon} onChange={setIcon} />
          </fieldset>
          <DialogFooter>
            <Button type="submit" disabled={pending || name.trim() === ''}>
              Criar espaço
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
