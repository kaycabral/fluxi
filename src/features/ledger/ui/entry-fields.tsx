'use client'

import { KIND_LABELS } from '@/features/ledger/core/labels'
import { addKnownTag, tagSuggestions } from '@/features/ledger/core/tags'
import type { EntryKind } from '@/features/ledger/core/types'
import {
  Badge,
  cn,
  Field,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
} from '@cbrl/design'
import { Undo2, X } from 'lucide-react'
import type * as React from 'react'
import { useEffect, useId, useState } from 'react'
import { SwitchRow } from './form-rows'

const KINDS: readonly EntryKind[] = ['income', 'expense', 'transfer']

/** "Estorno/reembolso": an expense that brings money back (stored positive). A line of a grouped list. */
export function RefundSwitch({
  id,
  checked,
  onChange,
}: {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <SwitchRow
      id={id}
      icon={<Undo2 />}
      label="Estorno/reembolso"
      checked={checked}
      onChange={onChange}
    />
  )
}

/** Entrada | Saída | Transferência (or just the `kinds` given). */
export function KindToggle({
  value,
  onChange,
  kinds = KINDS,
}: {
  value: EntryKind
  onChange: (kind: EntryKind) => void
  kinds?: readonly EntryKind[]
}) {
  return (
    <SegmentedControl
      aria-label="Tipo"
      className="w-full"
      value={value}
      onValueChange={(next) => {
        const kind = kinds.find((k) => k === next)
        if (kind) onChange(kind)
      }}
    >
      {kinds.map((kind) => (
        <SegmentedControlItem key={kind} value={kind}>
          {KIND_LABELS[kind]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

/**
 * Tag chips (Enter or comma adds what was typed) with an autocomplete of the
 * tags already in use: arrows move through it, Enter or a click picks one.
 */
export function TagsField({
  tags,
  suggestions,
  onChange,
}: {
  tags: string[]
  /** Every tag already in use, sorted. */
  suggestions: readonly string[]
  onChange: (tags: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  // Opens on typing or ↓, never on focus alone: the open list covers the
  // buttons below it (Duplicar), and a tap there picked a tag instead.
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const options = open ? tagSuggestions(suggestions, tags, draft) : []
  const highlighted = options[active]
  const expanded = options.length > 0

  // Escape on the open list closes only the list: the dialog listens on the
  // document in the capture phase, so this listens earlier, on the window.
  useEffect(() => {
    if (!expanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [expanded])

  const add = (tag: string) => {
    onChange(addKnownTag(tags, suggestions, tag))
    setDraft('')
    setActive(-1)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      if (options.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (i + step + options.length) % options.length)
    } else if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      add(highlighted ?? draft)
    }
  }

  return (
    <Field>
      <FieldLabel htmlFor="entry-tags">Tags</FieldLabel>
      {/* Over the input: the list of suggestions opens under it. */}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag) => (
            <Badge key={tag} variant="secondary" className="gap-1">
              #{tag}
              <button
                type="button"
                aria-label={`Remover tag ${tag}`}
                onClick={() => onChange(tags.filter((t) => t !== tag))}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <div className="relative">
        <Input
          id="entry-tags"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={highlighted === undefined ? undefined : `${listId}-${active}`}
          autoComplete="off"
          value={draft}
          placeholder="Ex.: viagem, casa"
          onChange={(e) => {
            setDraft(e.target.value)
            setActive(-1)
            setOpen(true)
          }}
          onBlur={() => {
            setOpen(false)
            if (draft.trim() !== '') add(draft)
          }}
          onKeyDown={onKeyDown}
        />
        {options.length > 0 && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Tags em uso"
            className="bg-popover text-popover-foreground absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border p-1 shadow-md"
          >
            {options.map((tag, index) => (
              <li
                key={tag}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={cn(
                  'hover:bg-accent hover:text-accent-foreground cursor-default rounded-sm px-2 py-1.5 text-sm',
                  index === active && 'bg-accent text-accent-foreground',
                )}
                // On mouse down, keeping the focus in the input: a blur would add the
                // half-typed draft. The keyboard picks through the input (combobox).
                onMouseDown={(e) => {
                  e.preventDefault()
                  add(tag)
                }}
              >
                #{tag}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Field>
  )
}
