import type { EntryFields } from './schemas'
import type { Entry } from './types'

/**
 * A bank-materialized entry is the bank's: only its description, category,
 * budget group and tags are the user's. Whether `fields` (the form's whole entry)
 * changes anything else of `entry` — refused by the writes and locked in the
 * sheet.
 */
export function changesBankFields(entry: Entry, fields: EntryFields): boolean {
  // How it repeats is not the entry's: it says which series it belongs to.
  return (
    fields.kind !== entry.kind ||
    fields.amountCents !== entry.amountCents ||
    fields.accountId !== entry.accountId ||
    fields.toAccountId !== entry.toAccountId ||
    fields.startMonth !== entry.startMonth ||
    fields.day !== entry.day
  )
}
