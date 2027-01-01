/**
 * The number of a day: red when the day ends below zero, today's circle
 * included. It is what says it; the amounts stay neutral, told by their sign.
 */
export function dayNumberClass({
  negative,
  isToday,
}: {
  negative: boolean
  isToday: boolean
}): string {
  if (isToday) {
    return negative ? 'bg-destructive text-white' : 'bg-interactive text-interactive-foreground'
  }
  return negative ? 'text-destructive' : ''
}
