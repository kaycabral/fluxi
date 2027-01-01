'use client'

import { useAction } from '@/features/ledger/ui/budget/shared'
import { archiveSpaceAction, updateSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import {
  SPACE_ICON_LABELS,
  SPACE_ICONS,
  type Space,
  type SpaceIconKey,
} from '@/features/spaces/core/space'
import { SPACE_ICON_COMPONENTS } from '@/features/spaces/ui/space-icon'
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
  IconPicker,
  Input,
  SettingsGroup,
  SettingsItem,
  SettingsStack,
  useAutosaveForm,
} from '@cbrl/design'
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
    <IconPicker<SpaceIconKey>
      aria-label="Ícone"
      value={value}
      disabled={disabled}
      onValueChange={onChange}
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
 * and budget stay the same. Any space but the personal one can be archived.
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
    <SettingsStack>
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
      {space.kind !== 'personal' && <ArchiveSpace space={space} />}
    </SettingsStack>
  )
}

function ArchiveSpace({ space }: { space: Space }) {
  const [asking, setAsking] = useState(false)
  const [pending, run] = useAction()
  return (
    <SettingsGroup title="Arquivar">
      <SettingsItem
        label="Arquivar espaço"
        description="O espaço sai da lista e você volta para o Pessoal. Nada é apagado."
      >
        <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>
          Arquivar
        </Button>
      </SettingsItem>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar “{space.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              O espaço sai da lista e você volta para o Pessoal. Nada é apagado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              pending={pending}
              onClick={(event) => {
                // Stays open, busy, until the space is archived.
                event.preventDefault()
                run(
                  () => archiveSpaceAction(space.id),
                  'Espaço arquivado.',
                  () => setAsking(false),
                )
              }}
            >
              Arquivar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsGroup>
  )
}
