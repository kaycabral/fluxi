'use client'

import { namePersonAction } from '@/features/ledger/adapters/actions/rename'
import { counterpartyInfo } from '@/features/ledger/core/counterparty'
import type { Entry } from '@/features/ledger/core/types'
import { Button, Input } from '@cbrl/design'
import { UserRound } from 'lucide-react'
import { useState } from 'react'
import { focusOnMount, useAction } from './budget/shared'
import { FormRow } from './form-rows'

/**
 * Who the other side is when it is a person, and a way to name them: the bank
 * often sends only the CPF. Named once, the name shows on every transaction
 * with them.
 */
export function PersonName({ entry }: { entry: Entry }) {
  // The open form keeps the entry it opened with; what was just saved wins.
  const [saved, setSaved] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [pending, run] = useAction()
  const name = saved ?? entry.counterpartyName ?? ''
  const info = counterpartyInfo({ ...entry, counterpartyName: name === '' ? null : name })
  const save = () => {
    const next = (draft ?? '').trim()
    run(
      () => namePersonAction({ entryId: entry.id, name: next }),
      next === ''
        ? 'Nome do banco de volta.'
        : 'Nome salvo em todas as transações com esta pessoa.',
      () => {
        setSaved(next)
        setDraft(null)
      },
    )
  }
  return (
    <FormRow
      icon={<UserRound />}
      label={
        <>
          <span className="sr-only">{info?.label}: </span>
          {info?.text}
        </>
      }
      control={
        draft === null && (
          <Button type="button" variant="link" size="sm" onClick={() => setDraft(name)}>
            {name === '' ? 'Dar nome' : 'Editar nome'}
          </Button>
        )
      }
    >
      {draft === null ? undefined : (
        <div className="flex w-full flex-wrap items-center gap-2">
          <Input
            ref={focusOnMount}
            aria-label="Nome da pessoa"
            placeholder="Quem é?"
            autoComplete="off"
            maxLength={120}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              // Saves the name, not the form around it.
              e.preventDefault()
              save()
            }}
          />
          <Button type="button" size="sm" disabled={pending} onClick={save}>
            Salvar nome
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
            Cancelar
          </Button>
        </div>
      )}
    </FormRow>
  )
}
