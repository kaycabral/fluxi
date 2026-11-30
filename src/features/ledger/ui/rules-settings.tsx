'use client'

import { deleteRuleAction } from '@/features/ledger/adapters/actions/categorize'
import { formatMoney } from '@/features/ledger/core/format'
import { ruleKey, ruleKeyLabel, type CategorizationRule } from '@/features/ledger/core/similar'
import { Button, SettingsGroup, SettingsItem } from '@cbrl/design'
import { Trash2 } from 'lucide-react'
import { useState, useTransition } from 'react'

const rangeLabel = (rule: Pick<CategorizationRule, 'minCents' | 'maxCents'>) =>
  rule.minCents === rule.maxCents
    ? formatMoney(rule.minCents)
    : `${formatMoney(rule.minCents)} a ${formatMoney(rule.maxCents)}`

/**
 * Configurações → Regras: what "Fazer isso sozinho daqui para frente"
 * recorded. Each rule shows the merchant or description it matches, the amount range
 * and what it sets; deleting stops it for new bank entries (what it already
 * classified stays).
 */
export function RulesSettings({
  rules,
  onChanged,
}: {
  rules: readonly CategorizationRule[]
  onChanged: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  if (rules.length === 0) {
    return (
      <SettingsGroup title="Regras">
        <p className="text-muted-foreground py-2.5 text-sm">
          Nenhuma regra ainda. Ao mudar a categoria de uma transação do banco, marque “Fazer isso
          sozinho daqui para frente”.
        </p>
      </SettingsGroup>
    )
  }

  const remove = (id: string) =>
    startTransition(async () => {
      const result = await deleteRuleAction({ id })
      if (!result.ok) return setError(result.error)
      setError(null)
      onChanged()
    })

  return (
    <SettingsGroup title="Regras">
      <ul className="divide-y" aria-label="Regras">
        {rules.map((rule) => (
          <li key={rule.id}>
            <SettingsItem
              label={ruleKeyLabel(rule)}
              description={`${rangeLabel(rule)} → ${
                [rule.categoryName, rule.budgetGroupName].filter(Boolean).join(' · ') || '—'
              }`}
            >
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={pending}
                onClick={() => remove(rule.id)}
                aria-label={`Excluir regra ${ruleKey(rule)}`}
              >
                <Trash2 />
              </Button>
            </SettingsItem>
          </li>
        ))}
      </ul>
      {error !== null && (
        <p role="alert" className="text-destructive py-2.5 text-sm">
          {error}
        </p>
      )}
    </SettingsGroup>
  )
}
