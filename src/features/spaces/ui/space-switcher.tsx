'use client'

import { useAction } from '@/features/ledger/ui/budget/shared'
import { switchSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import { switcherSpaces, type Space } from '@/features/spaces/core/space'
import {
  recentSpaces,
  searchSpaces,
  SPACE_MENU_INLINE_LIMIT,
} from '@/features/spaces/core/space-switcher'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { rememberRecentSpace, useRecentSpaces } from '@/features/spaces/ui/use-recent-spaces'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  GroupedList,
  GroupedListItem,
  SearchInput,
} from '@cbrl/design'
import { Plus } from 'lucide-react'
import { useState } from 'react'

/** The current space and all of the user's. */
export type SpaceChoice = { current: Space; all: readonly Space[] }

/** Switches the space, remembering it for the menu's quick list. */
export function useSwitchSpace({ current, all }: SpaceChoice) {
  const [pending, run] = useAction()
  const select = (id: string, onSwitched?: () => void) => {
    if (id === current.id) return
    rememberRecentSpace(switcherSpaces(all), current.id, id)
    run(() => switchSpaceAction(id), undefined, onSwitched)
  }
  return { pending, select }
}

/**
 * The spaces inside the account menu (desktop), laid out as Oilio's units: all
 * of them while they are few, else the recent ones and "Todos os espaços" with
 * a search.
 */
export function SpaceMenuItems({
  spaces,
  pending,
  onSelect,
  onCreate,
}: {
  spaces: SpaceChoice
  pending: boolean
  onSelect: (id: string) => void
  onCreate: () => void
}) {
  const recent = useRecentSpaces()
  const all = switcherSpaces(spaces.all)
  const compact = all.length > SPACE_MENU_INLINE_LIMIT
  const choices = (list: readonly Space[]) => (
    <SpaceRadios list={list} currentId={spaces.current.id} disabled={pending} onSelect={onSelect} />
  )
  return (
    <>
      <DropdownMenuLabel>Espaços</DropdownMenuLabel>
      {choices(compact ? recentSpaces(all, recent, spaces.current.id) : all)}
      {compact && <AllSpaces all={all} choices={choices} />}
      <DropdownMenuItem variant="highlight" onSelect={onCreate}>
        <Plus aria-hidden /> Novo espaço
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  )
}

function SpaceRadios({
  list,
  currentId,
  disabled,
  onSelect,
}: {
  list: readonly Space[]
  currentId: string
  disabled: boolean
  onSelect: (id: string) => void
}) {
  return (
    <DropdownMenuRadioGroup aria-label="Espaços" value={currentId} onValueChange={onSelect}>
      {list.map((space) => (
        <DropdownMenuRadioItem key={space.id} value={space.id} disabled={disabled}>
          <SpaceIcon icon={space.icon} labelled />
          <span className="truncate">{space.name}</span>
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

function AllSpaces({
  all,
  choices,
}: {
  all: readonly Space[]
  choices: (list: readonly Space[]) => React.ReactNode
}) {
  const [query, setQuery] = useState('')
  const found = searchSpaces(all, query)
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger value={`${all.length} espaços`}>
        Todos os espaços
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-64">
        <div className="p-1">
          <SpaceSearch
            query={query}
            onChange={setQuery}
            // The menu would take the letters as its own typeahead.
            onKeyDown={(event) => event.stopPropagation()}
          />
        </div>
        {found.length > 0 ? (
          choices(found)
        ) : (
          <DropdownMenuLabel className="text-muted-foreground font-normal">
            Nenhum espaço encontrado
          </DropdownMenuLabel>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

function SpaceSearch({
  query,
  onChange,
  onKeyDown,
}: {
  query: string
  onChange: (query: string) => void
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
}) {
  return (
    <SearchInput
      autoComplete="off"
      aria-label="Buscar espaço"
      placeholder="Buscar espaço"
      value={query}
      onChange={(event) => onChange(event.target.value)}
      onClear={() => onChange('')}
      clearLabel="Limpar busca"
      onKeyDown={onKeyDown}
    />
  )
}

/**
 * Phones: the switcher inside Configurações (the drawer's account card opens
 * the settings, not a menu), reached from the space card on top.
 */
export function SpaceSwitcherList({
  spaces,
  onSwitched,
  onCreate,
}: {
  spaces: SpaceChoice
  onSwitched: () => void
  onCreate: () => void
}) {
  const { pending, select } = useSwitchSpace(spaces)
  const [query, setQuery] = useState('')
  const all = switcherSpaces(spaces.all)
  const searchable = all.length > SPACE_MENU_INLINE_LIMIT
  const shown = searchable ? searchSpaces(all, query) : all
  return (
    <GroupedList title="Espaços">
      {searchable && (
        <div className="p-2">
          <SpaceSearch query={query} onChange={setQuery} />
        </div>
      )}
      {shown.map((space) => {
        const current = space.id === spaces.current.id
        return (
          <GroupedListItem
            key={space.id}
            icon={<SpaceIcon icon={space.icon} />}
            aria-current={current || undefined}
            accessory={current ? 'check' : undefined}
            disabled={pending}
            // Closing once the switch lands says the change was applied.
            onClick={() => select(space.id, onSwitched)}
          >
            {space.name}
          </GroupedListItem>
        )
      })}
      {shown.length === 0 && (
        <p className="text-muted-foreground px-4 py-3 text-base">Nenhum espaço encontrado</p>
      )}
      <GroupedListItem icon={<Plus />} className="text-info" onClick={onCreate}>
        Novo espaço
      </GroupedListItem>
    </GroupedList>
  )
}
