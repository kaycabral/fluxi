'use client'

import { setCategoryEmojiAction } from '@/features/ledger/adapters/actions/categorize'
import {
  categoryMark,
  EMOJI_SUGGESTIONS,
  groupEmoji,
  isEmoji,
} from '@/features/ledger/core/category-emoji'
import type { Category } from '@/features/ledger/core/types'
import {
  Button,
  cn,
  Input,
  ListItemMedia,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@cbrl/design'
import { CircleDashed, SmilePlus, Tag } from 'lucide-react'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'

/** Accessible name of the uncategorized mark. */
export const UNCATEGORIZED_LABEL = 'Sem categoria'

/**
 * The leading tile of a transaction row: the emoji of its main category (never
 * a subcategory's), a tag when the main category has no emoji, or a dashed
 * circle when it has no category yet, so what is left to categorize stands out.
 */
export function CategoryIcon({
  categoryId,
  categories,
  className,
}: {
  categoryId: string | null
  categories: readonly Pick<Category, 'id' | 'groupName' | 'emoji'>[]
  className?: string
}) {
  const mark = categoryMark(categoryId, categories)
  if (mark.kind === 'emoji') {
    return (
      <ListItemMedia role="img" aria-label={mark.groupName} className={cn('text-lg', className)}>
        {mark.emoji}
      </ListItemMedia>
    )
  }
  if (mark.kind === 'plain') {
    return (
      <ListItemMedia role="img" aria-label={mark.groupName} className={className}>
        <Tag aria-hidden />
      </ListItemMedia>
    )
  }
  return (
    <ListItemMedia
      role="img"
      aria-label={UNCATEGORIZED_LABEL}
      className={cn('ring-border ring-dashed bg-transparent ring-1', className)}
    >
      <CircleDashed aria-hidden />
    </ListItemMedia>
  )
}

/**
 * The emoji of a main category, chosen beside the category field: a grid of
 * suggestions, any other emoji typed in, or none. Applies to every
 * subcategory of the group.
 */
export function CategoryEmojiPicker({
  groupName,
  categories,
}: {
  groupName: string
  categories: readonly Pick<Category, 'groupName' | 'emoji'>[]
}) {
  const current = groupEmoji(groupName, categories)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [pending, startTransition] = useTransition()

  const save = (emoji: string | null) =>
    startTransition(async () => {
      const result = await setCategoryEmojiAction({ groupName, emoji })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setTyped('')
      setOpen(false)
    })

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Emoji de ${groupName}`}
          className="text-base"
        >
          {current ?? <SmilePlus />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid w-72 gap-3">
        <p className="text-sm font-medium">Emoji de {groupName}</p>
        <div role="group" aria-label="Sugestões" className="grid grid-cols-8 gap-1">
          {EMOJI_SUGGESTIONS.map((emoji) => (
            <Button
              key={emoji}
              type="button"
              variant={emoji === current ? 'secondary' : 'ghost'}
              size="icon-sm"
              className="text-base"
              aria-pressed={emoji === current}
              disabled={pending}
              onClick={() => save(emoji)}
            >
              {emoji}
            </Button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (isEmoji(typed.trim())) save(typed.trim())
          }}
        >
          <Input
            aria-label="Outro emoji"
            placeholder="Outro emoji"
            value={typed}
            maxLength={16}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={pending || !isEmoji(typed.trim())}>
            Usar
          </Button>
        </form>
        {current !== null && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => save(null)}
          >
            Remover emoji
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
