'use client'

import { OpenFinanceIcon } from '@/features/bank-feed/ui/open-finance-icon'
import {
  AppBarActions,
  AppBarButton,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cbrl/design'
import { Landmark, Plus } from 'lucide-react'
import type * as React from 'react'

/** Opens Pluggy's window (`useConnectBank`); `busy` while it is on its way. */
export type ConnectBank = { connect: () => void; busy: boolean }

/** "Reconectar", on a connection that ended or that the bank refuses. */
export function ReconnectButton({ bank, name }: { bank: ConnectBank; name: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={bank.busy}
      onClick={bank.connect}
      aria-label={`Reconectar ${name}`}
    >
      Reconectar
    </Button>
  )
}

/** What the "+" opens: a bank to connect or an account kept by hand. */
function AddMenu({
  connectBank,
  onNewAccount,
  children,
}: {
  connectBank: ConnectBank
  onNewAccount: () => void
  children: React.ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={connectBank.connect}>
          <OpenFinanceIcon /> Conectar banco
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onNewAccount}>
          <Landmark /> Conta manual
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type AddProps = {
  /** Null where connecting is not offered: "+" is then "Nova conta" itself. */
  connectBank: ConnectBank | null
  onNewAccount: () => void
}

/** "Adicionar", by the title of the section on larger screens. */
export function AddAccountButton({ connectBank, onNewAccount }: AddProps) {
  if (connectBank === null) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={onNewAccount}>
        <Plus /> Nova conta
      </Button>
    )
  }
  return (
    <AddMenu connectBank={connectBank} onNewAccount={onNewAccount}>
      <Button type="button" variant="outline" size="sm" pending={connectBank.busy}>
        <Plus /> Adicionar
      </Button>
    </AddMenu>
  )
}

/** The same on phones: "+" on the settings bar. */
export function AddAccountAction({ connectBank, onNewAccount }: AddProps) {
  return (
    <AppBarActions>
      {connectBank === null ? (
        <AppBarButton aria-label="Nova conta" onClick={onNewAccount}>
          <Plus />
        </AppBarButton>
      ) : (
        <AddMenu connectBank={connectBank} onNewAccount={onNewAccount}>
          <AppBarButton aria-label="Adicionar" disabled={connectBank.busy}>
            <Plus />
          </AppBarButton>
        </AddMenu>
      )}
    </AppBarActions>
  )
}
