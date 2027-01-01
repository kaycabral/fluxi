import 'server-only'

import { isoDayOf } from '@/features/ledger/core/format'
import { FUTURE_PAID_DATE, isPayableDate } from '@/features/ledger/core/pay-dates'
import {
  changeDaySchema,
  createEntrySchema,
  deleteEntrySchema,
  flipBankSignSchema,
  markPaidSchema,
  paymentKeySchema,
  undoSchema,
  updateEntrySchema,
} from '@/features/ledger/core/schemas'
import {
  changeOccurrenceDay,
  createEntry,
  deleteEntry,
  flipBankEntrySign,
  updateEntry,
} from './ledger.write'
import { markOccurrencePaid, unmarkOccurrencePaid } from './payments.write'
import { undoLastAction } from './undo.write'
import { write } from './use-case'

/** What can be done to transactions. */
export const entries = {
  create: write(createEntrySchema, ({ scope, today }, { id, fields, paid }) =>
    createEntry(scope, id, fields, paid ? today : null),
  ),
  update: write(updateEntrySchema, ({ scope, today }, input) =>
    updateEntry(scope, input.entryId, input.fields, {
      ...(input.month === null ? {} : { month: input.month, scope: input.scope }),
      today,
    }),
  ),
  delete: write(deleteEntrySchema, ({ scope }, input) =>
    deleteEntry(
      scope,
      input.entryId,
      input.month === null ? null : { month: input.month, scope: input.scope },
    ),
  ),
  changeDay: write(changeDaySchema, ({ scope }, input) => changeOccurrenceDay(scope, input)),
  /** "Inverter entrada/saída" of a bank entry the bank reported in the wrong direction. */
  flipBankSign: write(flipBankSignSchema, ({ scope }, { entryId }) =>
    flipBankEntrySign(scope, entryId, isoDayOf(new Date())),
  ),
  /** Idempotent. Paying records a fact: a date after today is refused, whatever was sent. */
  markPaid: write(markPaidSchema, async ({ scope, today }, { paidOn = today, ...key }) =>
    isPayableDate(paidOn, today)
      ? markOccurrencePaid(scope, { ...key, paidOn })
      : { ok: false, error: FUTURE_PAID_DATE },
  ),
  unmarkPaid: write(paymentKeySchema, ({ scope }, key) => unmarkOccurrencePaid(scope, key)),
  /** The token only ever reaches the caller's own record. */
  undo: write(undoSchema, ({ scope }, { token }) => undoLastAction(scope, token)),
}
