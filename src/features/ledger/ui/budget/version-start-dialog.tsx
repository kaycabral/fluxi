'use client'

import { saveBudgetVersionAction } from '@/features/ledger/adapters/actions/budget'
import type { Targets } from '@/features/ledger/core/budget'
import { addMonths, monthRange, type Month } from '@/features/ledger/core/month'
import type { BudgetVersion } from '@/features/ledger/core/types'
import { CreateDialog, Field, FieldLabel } from '@cbrl/design'
import { useState } from 'react'
import { MonthSelect } from '../selects'
import { useAction } from './shared'

/** Dialog that picks the start month of a new version (or moves the current one). */
export function VersionStartDialog({
  open,
  onOpenChange,
  mode,
  version,
  versions,
  today,
  targets,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'create' | 'move'
  version: BudgetVersion
  versions: readonly BudgetVersion[]
  today: Month
  targets: Targets
  onSaved: (startsMonth: Month) => void
}) {
  const taken = new Set(
    versions.filter((p) => p.id !== version.id || mode === 'create').map((p) => p.startsMonth),
  )
  const options = monthRange(addMonths(today, -36), addMonths(today, 24)).filter(
    (m) => !taken.has(m),
  )
  const fallback = mode === 'create' ? addMonths(today, 1) : version.startsMonth
  const [month, setMonth] = useState<Month>(
    options.includes(fallback) ? fallback : (options.at(-1) ?? fallback),
  )
  const [pending, run] = useAction()
  const save = () =>
    run(
      () =>
        saveBudgetVersionAction({
          id: mode === 'create' ? null : version.id,
          startsMonth: month,
          targets,
        }),
      mode === 'create' ? 'Nova versão criada.' : 'Início da versão alterado.',
      () => {
        onOpenChange(false)
        onSaved(month)
      },
    )
  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      title={mode === 'create' ? 'Nova versão do orçamento' : 'Mudar início'}
      description={
        mode === 'create'
          ? 'Use quando as proporções mudarem (aluguel, aumento, filho…). A nova versão começa com as metas que estão na tela; os meses anteriores continuam medidos pela versão deles.'
          : 'A versão passa a valer a partir do mês escolhido, até a próxima versão começar.'
      }
      submitLabel={mode === 'create' ? 'Criar versão' : 'Salvar'}
      pending={pending}
      onSubmit={save}
    >
      <Field>
        <FieldLabel htmlFor="version-start">Vale a partir de</FieldLabel>
        <MonthSelect id="version-start" months={options} value={month} onValueChange={setMonth} />
      </Field>
    </CreateDialog>
  )
}
