'use client'

import { ACCESS_LABELS, isAgentAccess, type AgentAccess } from '@/features/agents/core/access'
import { RadioCard, RadioCardGroup } from '@cbrl/design'

/** What the agent may do, said in full; a choice only when there is one. */
export function AccessChoice({
  offered,
  value,
  onChange,
}: {
  offered: readonly AgentAccess[]
  value: AgentAccess
  onChange: (access: AgentAccess) => void
}) {
  if (offered.length === 1) {
    return (
      <div className="grid gap-1 text-sm">
        <p className="font-medium">{ACCESS_LABELS[value].name}</p>
        <p className="text-muted-foreground">{ACCESS_LABELS[value].about}</p>
      </div>
    )
  }
  return (
    <RadioCardGroup
      aria-label="O que ele pode fazer"
      value={value}
      onValueChange={(next) => {
        if (isAgentAccess(next)) onChange(next)
      }}
    >
      {offered.map((access) => (
        <RadioCard
          key={access}
          value={access}
          title={ACCESS_LABELS[access].name}
          description={ACCESS_LABELS[access].about}
        />
      ))}
    </RadioCardGroup>
  )
}
