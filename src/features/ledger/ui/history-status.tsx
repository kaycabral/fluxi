'use client'

import { Button, Spinner } from '@cbrl/design'

/** Says the months on screen are still arriving, or that they did not. */
export function HistoryStatus({
  failed,
  onRetry,
  label = 'Carregando valores…',
}: {
  failed: boolean
  onRetry: () => void
  label?: string
}) {
  return (
    <div
      role="status"
      className="text-muted-foreground flex items-center gap-2 text-sm whitespace-nowrap"
    >
      {failed ? (
        <>
          Não deu para carregar.
          <Button variant="ghost" size="sm" onClick={onRetry}>
            Tentar de novo
          </Button>
        </>
      ) : (
        <>
          <Spinner className="size-4" /> {label}
        </>
      )}
    </div>
  )
}
