'use client'

import { useAction } from '@/features/ledger/ui/budget/shared'
import { updateSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import {
  SPACE_ICON_LABELS,
  SPACE_ICONS,
  type Space,
  type SpaceIconKey,
} from '@/features/spaces/core/space'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { Button, cn, Input, SettingsGroup, SettingsItem } from '@cbrl/design'
import { useState } from 'react'

/** The icons a space can wear, as a radio group of icon buttons. */
export function SpaceIconPicker({
  value,
  onChange,
  disabled,
}: {
  value: SpaceIconKey
  onChange: (icon: SpaceIconKey) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-label="Ícone" className="grid grid-cols-5 gap-2">
      {SPACE_ICONS.map((key) => (
        <Button
          key={key}
          type="button"
          role="radio"
          variant="outline"
          size="icon"
          disabled={disabled}
          aria-checked={value === key}
          aria-label={SPACE_ICON_LABELS[key]}
          title={SPACE_ICON_LABELS[key]}
          onClick={() => onChange(key)}
          className={cn(value === key && 'border-primary bg-primary/10 ring-primary/40 ring-2')}
        >
          <SpaceIcon icon={key} />
        </Button>
      ))}
    </div>
  )
}

/**
 * Configurações → Espaço: the current space's name (saved on blur or Enter)
 * and icon (saved on pick). Accounts, transactions and budget stay the same.
 */
export function SpaceSettings({ space }: { space: Space }) {
  const [name, setName] = useState(space.name)
  const [icon, setIcon] = useState<SpaceIconKey>(space.icon)
  const [pending, run] = useAction()
  const save = (next: { name: string; icon: SpaceIconKey }) =>
    run(() => updateSpaceAction({ id: space.id, ...next }), 'Espaço atualizado.')

  const saveName = () => {
    const trimmed = name.trim()
    if (trimmed === '' || trimmed === space.name) return setName(space.name)
    save({ name: trimmed, icon })
  }
  const pickIcon = (next: SpaceIconKey) => {
    if (next === icon) return
    setIcon(next)
    save({ name: space.name, icon: next })
  }

  return (
    <SettingsGroup title="Espaço">
      <SettingsItem label={<label htmlFor="space-settings-name">Nome</label>}>
        <Input
          id="space-settings-name"
          value={name}
          maxLength={40}
          disabled={pending}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setName(space.name)
          }}
        />
      </SettingsItem>
      <SettingsItem label="Ícone">
        <SpaceIconPicker value={icon} onChange={pickIcon} disabled={pending} />
      </SettingsItem>
    </SettingsGroup>
  )
}
