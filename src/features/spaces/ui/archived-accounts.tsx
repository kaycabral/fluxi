'use client'

import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { setAccountArchivedAction } from '@/features/ledger/adapters/actions/accounts'
import { ACCOUNT_TYPE_LABELS } from '@/features/ledger/core/labels'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import { DeleteAccountDialog } from '@/features/ledger/ui/account-dialogs'
import { AccountLabel } from '@/features/ledger/ui/account-label'
import { useAction } from '@/features/ledger/ui/budget/shared'
import { Button, SettingsGroup, SettingsItem } from '@cbrl/design'
import { EyeOff, Trash2 } from 'lucide-react'
import { useState } from 'react'

/** "Arquivadas", at the end and folded: whatever the bank, connected or not. */
export function ArchivedAccounts({
  accounts,
  agencyOf,
  onChanged,
}: {
  accounts: readonly ManagedAccount[]
  /** "Ag. 0020", when it is what tells it from another one. */
  agencyOf: (account: ManagedAccount) => string | null
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState<ManagedAccount | null>(null)
  const [pending, run] = useAction()
  if (accounts.length === 0) return null
  return (
    <SettingsGroup
      title="Arquivadas"
      listLabel={open ? 'Contas arquivadas' : undefined}
      action={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-label={open ? 'Esconder arquivadas' : `Mostrar arquivadas (${accounts.length})`}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Esconder' : `Mostrar (${accounts.length})`}
        </Button>
      }
    >
      {open &&
        accounts.map((account) => (
          <SettingsItem
            key={account.id}
            as="li"
            leading={<BankLogo name={account.bankName} />}
            label={<AccountLabel name={account.name} hints={account.numberHints} />}
            description={[ACCOUNT_TYPE_LABELS[account.type], agencyOf(account)]
              .filter((fact) => fact !== null)
              .join(' · ')}
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              aria-label={`Desarquivar ${account.name}`}
              onClick={() =>
                run(
                  () => setAccountArchivedAction({ id: account.id, archived: false }),
                  'Conta de volta às listas.',
                  onChanged,
                )
              }
            >
              Desarquivar
            </Button>
            {account.deletable && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={pending}
                aria-label={
                  account.connected
                    ? `Não usar ${account.name} no Fluxi`
                    : `Excluir ${account.name}`
                }
                onClick={() => setDeleting(account)}
              >
                {account.connected ? <EyeOff /> : <Trash2 />}
              </Button>
            )}
          </SettingsItem>
        ))}
      {deleting !== null && (
        <DeleteAccountDialog
          account={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null)
            onChanged?.()
          }}
        />
      )}
    </SettingsGroup>
  )
}
