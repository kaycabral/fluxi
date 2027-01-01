import { CardTitle, InfoHint } from '@cbrl/design'
import type { ReactNode } from 'react'

/** A dashboard card's title, with the "i" that says where its numbers come from. */
export function Heading({ children, info }: { children: ReactNode; info: string }) {
  return (
    <CardTitle className="flex items-center gap-1">
      <h2>{children}</h2>
      <InfoHint>{info}</InfoHint>
    </CardTitle>
  )
}
