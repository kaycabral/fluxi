'use client'

import { cn, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@cbrl/design'
import { Landmark } from 'lucide-react'

export const BANK_MARK_LABEL = 'Vem do banco'

/**
 * The discreet "banco" mark of an entry materialized from the bank feed
 * (`entry.fromBank`): a small landmark icon, "Vem do banco" on hover. Inside a
 * button (calendar chips) pass `tooltip={false}`: the icon keeps its label and
 * the button's own title says it.
 */
export function BankMark({ className, tooltip = true }: { className?: string; tooltip?: boolean }) {
  const icon = (
    <span
      role="img"
      aria-label={BANK_MARK_LABEL}
      // The icon is 0.8em, so it keeps its weight against the text at any size
      // (12px desktop meta, ~15px phone line), and its middle sits on the
      // capitals' middle (~0.375em above the baseline: 0.375em - 0.4em).
      // Centering on the line box leaves it off, since system fonts don't
      // center their capitals in it. Inside a flex row `self-center` takes over.
      className={cn(
        'text-muted-foreground inline-block shrink-0 self-center align-[-0.025em]',
        className,
      )}
    >
      <Landmark aria-hidden className="block size-[0.8em]" />
    </span>
  )
  if (!tooltip) return icon
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{icon}</TooltipTrigger>
        <TooltipContent>{BANK_MARK_LABEL}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
