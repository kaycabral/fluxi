'use client'

import { useAction } from '@/features/ledger/ui/budget/shared'
import {
  addOwnBankAction,
  bringPluggyAccessAction,
  removePluggyAccessAction,
} from '@/features/spaces/adapters/actions/connect-bank'
import type { PluggyAccessState } from '@/features/spaces/core/pluggy-access'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  CreateDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  PasswordInput,
  SettingsGroup,
  SettingsItem,
} from '@cbrl/design'
import { Ellipsis, KeyRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { followBank } from './use-connect-bank'

const PASSPORT = 'https://passport.pluggy.ai'

function PassportLink() {
  return (
    <a href={PASSPORT} target="_blank" rel="noopener noreferrer" className="underline">
      Pluggy Passport
    </a>
  )
}

/** One step of the way to the first bank, right above the fields it fills. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1 text-sm">
      <h3 className="font-medium">
        {n}. {title}
      </h3>
      <p className="text-muted-foreground">{children}</p>
    </section>
  )
}

/**
 * A bank of the user's own, from the Pluggy Passport. The first time (or with
 * another key) it takes the key too; then only the bank's code, which Pluggy
 * gives no way to list for a personal access.
 */
export function OwnBankDialog({
  withKey,
  onClose,
  onConnected,
  onArrived,
}: {
  withKey: boolean
  onClose: () => void
  onConnected: () => void
  /** The sync has read the bank (or it is taking long). */
  onArrived: () => void
}) {
  const [pending, run] = useAction()
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [itemId, setItemId] = useState('')
  const filled = [itemId, ...(withKey ? [clientId, clientSecret] : [])].every((v) => v.trim())

  const submit = () => {
    const bank = itemId.trim()
    run(
      () =>
        withKey
          ? bringPluggyAccessAction({
              clientId: clientId.trim(),
              clientSecret: clientSecret.trim(),
              itemId: bank,
            })
          : addOwnBankAction(bank),
      undefined,
      () => {
        onConnected()
        void followBank(bank).then(onArrived)
      },
    )
  }

  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Conectar banco"
      submitLabel="Conectar"
      canSubmit={filled}
      pending={pending}
      onSubmit={submit}
    >
      {withKey && (
        <>
          <Step n={1} title="Conecte os seus bancos no Passport">
            Abra o <PassportLink />, crie a sua conta (é grátis) e autorize cada banco que quer ver
            no Fluxi.
          </Step>
          <Step n={2} title="Crie o acesso">
            Ainda no Passport, em “Acesso via API”, escolha os bancos e toque em “Criar acesso”.
            Copie os dois códigos para cá: o Client Secret só aparece uma vez.
          </Step>
          <Field>
            <FieldLabel htmlFor="own-client-id">Client ID</FieldLabel>
            <Input
              id="own-client-id"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="own-client-secret">Client Secret</FieldLabel>
            <PasswordInput
              id="own-client-secret"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              // Not a password of this site: keeps managers from saving it as one.
              autoComplete="off"
              spellCheck={false}
              required
            />
          </Field>
        </>
      )}
      {withKey ? (
        <Step n={3} title="Copie o código do banco">
          Em “Conexões na API”, espere o banco ficar “Disponível na API” e copie o código que
          aparece embaixo dele. Comece por um; os outros você adiciona depois, só com o código.
        </Step>
      ) : (
        <p className="text-muted-foreground text-sm">
          No <PassportLink />, em “Acesso via API”, adicione o banco em “Conexões na API”. Quando
          aparecer “Disponível na API”, copie o código embaixo dele.
        </p>
      )}
      <Field>
        <FieldLabel htmlFor="own-item-id">Código do banco (itemId)</FieldLabel>
        <Input
          id="own-item-id"
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          required
        />
        <FieldDescription>
          As contas e as transações chegam em alguns minutos e depois se atualizam sozinhas.
        </FieldDescription>
      </Field>
      {withKey && (
        <p className="text-muted-foreground text-sm">
          Quem tem essa chave consegue ler os seus dados bancários. Ao conectar, você autoriza o
          Fluxi a usá-la só para trazer as suas contas. Ela é guardada cifrada, não é mostrada de
          novo, e você pode revogá-la no Passport quando quiser.
        </p>
      )}
    </CreateDialog>
  )
}

/** The key the user brought: change it or take it away. Nothing of it is ever shown. */
export function PluggyKeySettings({
  state,
  onReplace,
  onChanged,
}: {
  state: PluggyAccessState
  onReplace: () => void
  onChanged?: () => void
}) {
  const [pending, run] = useAction()
  const [removing, setRemoving] = useState(false)
  if (state !== 'active' && state !== 'refused') return null
  return (
    <SettingsGroup title="Pluggy Passport">
      <SettingsItem
        leading={<KeyRound className="size-5" />}
        label="Sua chave de acesso"
        description={
          state === 'active'
            ? 'Guardada com segurança. Traz os seus bancos de hora em hora.'
            : 'A Pluggy não aceita mais esta chave. Gere outra no Passport e troque aqui.'
        }
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Opções da chave">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onReplace}>Trocar chave</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setRemoving(true)}>Remover chave</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SettingsItem>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover a chave?</AlertDialogTitle>
            <AlertDialogDescription>
              Os seus bancos param de sincronizar. As contas e as transações continuam no Fluxi.
              Para encerrar o acesso de vez, revogue a chave também no Passport.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              pending={pending}
              onClick={(event) => {
                event.preventDefault()
                run(removePluggyAccessAction, 'Chave removida.', () => {
                  setRemoving(false)
                  onChanged?.()
                })
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsGroup>
  )
}
