'use client'

import { updateSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import {
  isSpaceIcon,
  SPACE_ICON_LABELS,
  SPACE_ICONS,
  type Space,
  type SpaceIconKey,
} from '@/features/spaces/core/space'
import { SPACE_ICON_COMPONENTS } from '@/features/spaces/ui/space-icon'
import { IconPicker, Input, SettingsGroup, SettingsItem, useAutosaveForm } from '@cbrl/design'
import { useState } from 'react'

/** The icons a space can wear (the DS `IconPicker` radiogroup). */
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
    <IconPicker
      aria-label="Ícone"
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (isSpaceIcon(next)) onChange(next)
      }}
      options={SPACE_ICONS.map((key) => ({
        value: key,
        label: SPACE_ICON_LABELS[key],
        icon: SPACE_ICON_COMPONENTS[key],
      }))}
    />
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
