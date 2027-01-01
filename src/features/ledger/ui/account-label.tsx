/** `name` without the last digits it may end with ("Cartão 1234" → "Cartão"): they show beside it. */
export function withoutDigits(name: string, hints: readonly string[]): string {
  const hint = hints.find((h) => h !== '' && name.endsWith(h))
  if (hint === undefined) return name
  return name.slice(0, -hint.length).replace(/[\s•*·-]+$/, '') || name
}

/**
 * An account and the last digits of the bank account or card behind it, on one
 * line: a long name truncates, the digits never do.
 */
export function AccountLabel({
  name,
  hints = [],
  title,
}: {
  name: string
  hints?: readonly string[]
  /** On hover (the bank's own name for it). */
  title?: string
}) {
  return (
    <span className="flex min-w-0 gap-1.5" title={title}>
      <span className="truncate">{withoutDigits(name, hints)}</span>
      {hints.length > 0 && (
        <span className="text-muted-foreground shrink-0">
          {hints.map((h) => `••${h}`).join(', ')}
        </span>
      )}
    </span>
  )
}
