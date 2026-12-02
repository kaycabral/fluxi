'use client'

import { updateSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import {
  SPACE_ICON_LABELS,
  SPACE_ICONS,
  type Space,
  type SpaceIconKey,
} from '@/features/spaces/core/space'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { Input, SettingsGroup, SettingsItem, useAutosaveForm } from '@cbrl/design'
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
        <button
          key={key}
          type="button"
          role="radio"
          disabled={disabled}
          aria-checked={value === key}
          aria-label={SPACE_ICON_LABELS[key]}
          title={SPACE_ICON_LABELS[key]}
          onClick={() => onChange(key)}
          className="border-border-subtle hover:bg-accent focus-visible:ring-ring/50 aria-checked:border-interactive aria-checked:ring-interactive aria-checked:[&_svg]:text-foreground ease-standard grid size-9 place-items-center rounded-lg border transition-colors duration-150 outline-none focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 aria-checked:ring-1"
        >
          <SpaceIcon icon={key} />
        </button>
      ))}
    </div>
  )
}

/**
 * Configurações → Espaço: the current space's name and icon, saved by the DS
 * autosave form (name on blur or Enter, icon on pick). Accounts, transactions
 * and budget stay the same.
 */
export function SpaceSettings({ space }: { space: Space }) {
  const [icon, setIcon] = useState<SpaceIconKey>(space.icon)
  const { formProps, error, pending, saveSoon, saveAction } = useAutosaveForm({
    submit: (formData) =>
      updateSpaceAction({
        id: space.id,
        name: formData.get('name'),
        icon: formData.get('icon'),
      }),
    successMessage: 'Espaço atualizado.',
  })
  // The hidden field follows the state; `saveSoon` reads the form after this render.
  const pickIcon = (next: SpaceIconKey) => {
    setIcon(next)
    saveSoon()
  }

  return (
    <form {...formProps}>
      {/* Phones: the ✓ on the settings bar saves (larger screens save on blur). */}
      {saveAction}
      <SettingsGroup title="Espaço">
        <SettingsItem htmlFor="space-settings-name" label="Nome" description={error ?? undefined}>
          <Input
            id="space-settings-name"
            name="name"
            defaultValue={space.name}
            maxLength={40}
            required
          />
        </SettingsItem>
        <SettingsItem label="Ícone">
          <input type="hidden" name="icon" value={icon} />
          <SpaceIconPicker value={icon} onChange={pickIcon} disabled={pending} />
        </SettingsItem>
      </SettingsGroup>
    </form>
  )
}
