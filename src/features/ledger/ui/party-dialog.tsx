'use client'

import { categorizeEntriesAction } from '@/features/ledger/adapters/actions/categorize'
import {
  rememberPartyCategoryAction,
  renameEntriesAction,
} from '@/features/ledger/adapters/actions/rename'
import { formatMoney } from '@/features/ledger/core/format'
import type { SamePartyResult } from '@/features/ledger/core/same-party'
import { displayName } from '@/features/ledger/core/text-case'
import type { LedgerRefs } from '@/features/ledger/core/view'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  ScrollArea,
} from '@cbrl/design'
import { useState, useTransition } from 'react'
import { AccountMark } from './account-mark'

/** What the user just changed on a bank entry of a known party. */
export type PartyOffer = SamePartyResult & {
  kind: 'income' | 'expense'
  /** The new name, when it changed. */
  name: string | null
  /** The new category / budget group, when either changed. */
  category: { categoryId: string | null; budgetGroup: string | null } | null
}

const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`

/**
 * Whether a change on a bank entry is worth offering for its party: the party
 * is known (by document) and something changed that the other entries or the
 * remembered choice don't have yet.
 */
export function partyOfferWorthIt(offer: PartyOffer): boolean {
  if (!offer.known) return false
  const others = targets(offer)
  const name = offer.name
  const category = offer.category
  const newName =
    name !== null && (offer.remembered.name !== name || others.some((c) => c.description !== name))
  const newCategory =
    category !== null &&
    (category.categoryId !== null || category.budgetGroup !== null) &&
    (offer.remembered.category?.categoryId !== category.categoryId ||
      offer.remembered.category?.budgetGroup !== category.budgetGroup ||
      others.some(
        (c) => c.categoryId !== category.categoryId || c.budgetGroup !== category.budgetGroup,
      ))
  return newName || newCategory
}

/** The entries the change can go to: a category only to the same direction. */
function targets(offer: PartyOffer) {
  return offer.category === null || offer.name !== null
    ? offer.candidates
    : offer.candidates.filter((c) => c.kind === offer.kind)
}

/**
 * "Outras transações da mesma empresa/pessoa": after renaming or categorizing a
 * bank entry whose party the bank identified by document, the other entries of
 * that party, each with a checkbox, and "Usar nas próximas", which makes new
 * entries of the party arrive with the name/category (existing ones change only
 * if checked; changing one later changes only that one). A rename preselects
 * every entry; a category preselects only the uncategorized ones.
 */
export function PartyDialog({
  offer,
  refs,
  onDone,
}: {
  offer: PartyOffer
  refs: Pick<LedgerRefs, 'accounts' | 'banks' | 'categories' | 'budgetGroups'>
  onDone: () => void
}) {
  const list = targets(offer)
  const [checked, setChecked] = useState(
    () =>
      new Set(
        list
          .filter((c) =>
            offer.name !== null
              ? c.description !== offer.name
              : c.kind === offer.kind && c.categoryId === null && c.budgetGroup === null,
          )
          .map((c) => c.id),
      ),
  )
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const toggle = (id: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const categoryLabel = (categoryId: string | null, budgetGroup: string | null) =>
    [
      refs.categories.find((c) => c.id === categoryId)?.name,
      refs.budgetGroups.find((p) => p.key === budgetGroup)?.name,
    ]
      .filter(Boolean)
      .join(' · ')

  const who = offer.partyKind === 'p' ? 'pessoa ou empresa' : 'empresa'
  const party = offer.partyName ?? `mesma ${who}`
  const what = [
    offer.name !== null ? `o nome “${offer.name}”` : null,
    offer.category !== null
      ? `a categoria ${categoryLabel(offer.category.categoryId, offer.category.budgetGroup) || 'escolhida'}`
      : null,
  ]
    .filter(Boolean)
    .join(' e ')

  function apply() {
    startTransition(async () => {
      const ids = [offer.reference.id, ...checked]
      const sameKind = [
        offer.reference.id,
        ...list.filter((c) => checked.has(c.id) && c.kind === offer.kind).map((c) => c.id),
      ]
      const results = await Promise.all([
        offer.name !== null && (checked.size > 0 || remember)
          ? renameEntriesAction({
              entryIds: ids,
              name: offer.name,
              ...(remember ? { rememberFromEntryId: offer.reference.id } : {}),
            })
          : null,
        offer.category !== null && sameKind.length > 1
          ? categorizeEntriesAction({ entryIds: sameKind, ...offer.category })
          : null,
        offer.category !== null && remember
          ? rememberPartyCategoryAction({ entryId: offer.reference.id, ...offer.category })
          : null,
      ])
      const failed = results.find((r) => r !== null && !r.ok)
      if (failed && !failed.ok) {
        setError(failed.error)
        return
      }
      onDone()
    })
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDone()
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Usar em outras transações de {party}?</DialogTitle>
          <DialogDescription>
            O banco identificou a mesma {who} pelo documento. Aplicar {what}:
          </DialogDescription>
        </DialogHeader>
        {list.length > 0 && (
          <ScrollArea className="max-h-72">
            <ul className="grid gap-1 pr-3" aria-label="Transações da mesma empresa ou pessoa">
              {list.map((c) => {
                const now = categoryLabel(c.categoryId, c.budgetGroup)
                return (
                  <li key={c.id}>
                    <Label
                      htmlFor={`party-${c.id}`}
                      className="hover:bg-muted/50 flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 font-normal"
                    >
                      <Checkbox
                        id={`party-${c.id}`}
                        checked={checked.has(c.id)}
                        onCheckedChange={(on) => toggle(c.id, on === true)}
                      />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate text-sm">{displayName(c.description)}</span>
                        <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
                          {dayLabel(c.date)}
                          <AccountMark accountId={c.accountId} data={refs} size="line" />
                          {offer.category !== null && <span className="truncate">{now}</span>}
                        </span>
                      </span>
                      <span className="text-sm tabular-nums">{formatMoney(c.amountCents)}</span>
                    </Label>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        )}
        <Label
          htmlFor="party-remember"
          className="flex cursor-pointer items-center gap-3 rounded-md border p-3 font-normal"
        >
          <Checkbox
            id="party-remember"
            checked={remember}
            onCheckedChange={(on) => setRemember(on === true)}
          />
          <span className="grid gap-0.5 text-sm">
            Usar nas próximas
            <span className="text-muted-foreground text-xs">
              As novas de {party} já chegam assim; dá para mudar uma sem mexer nas outras.
            </span>
          </span>
        </Label>
        {error !== null && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onDone} disabled={pending}>
            Agora não
          </Button>
          <Button onClick={apply} pending={pending} disabled={checked.size === 0 && !remember}>
            {checked.size > 0 ? `Aplicar a ${checked.size}` : 'Só nas próximas'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
