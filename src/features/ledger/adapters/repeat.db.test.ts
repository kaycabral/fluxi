// The repetition of an entry made by hand turned on, off or into another, on the
// LOCAL stack. No bank here: what happened is what already came due.
import type { EntryFields } from '@/features/ledger/core/schemas'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  entryRows,
  expense,
  ledgerUser,
  overrideRows,
  paymentRows,
  type LedgerUser,
} from './ledger.db-fixtures'
import { createEntry, updateEntry, type EditContext } from './ledger.write'
import { undoLastAction } from './undo.write'

const TODAY = '2026-12-28'
const OFF = { recurrence: 'none', subscription: false } as const

let user: LedgerUser
let id: string

const fields = (patch: Partial<EntryFields> = {}) =>
  expense(user.accountId, { startMonth: '2026-10', subscription: true, ...patch })

async function save(patch: Partial<EntryFields>, at: EditContext = {}) {
  const result = await updateEntry(user.scope, id, fields(patch), { today: TODAY, ...at })
  if (!result.ok || result.undo === undefined) throw new Error(JSON.stringify(result))
  return result.undo
}
const at = (month: string): EditContext => ({ month, scope: null })
const stored = async () =>
  (await entryRows(user.scope)).map((e) => [
    e.recurrence,
    e.start_month.slice(0, 7),
    e.end_month?.slice(0, 7) ?? null,
    e.amount_cents,
  ])

beforeEach(async () => {
  user = await ledgerUser('repeat')
  id = randomUUID()
  await createEntry(user.scope, id, fields(), TODAY)
})

describe('the repetition switch of an entry made by hand', () => {
  it('turned off, keeps what happened and drops what was ahead', async () => {
    const undo = await save({ ...OFF, startMonth: '2027-02' }, at('2027-02'))
    expect(await stored()).toEqual([['monthly', '2026-10', '2026-12', -200000]])
    expect(await entryRows(user.scope)).toMatchObject([{ subscription: true }])
    expect(await paymentRows(user.scope.userId)).toHaveLength(3)
    await undoLastAction(user.scope, undo)
    expect(await stored()).toEqual([['monthly', '2026-10', null, -200000]])
  })

  it('off already, takes an edit without coming back, and on again goes on from today', async () => {
    await save({ ...OFF, startMonth: '2026-11', amountCents: -210000 }, at('2026-11'))
    expect(await overrideRows(id)).toMatchObject([{ month: '2026-11-01', amount_cents: -210000 }])
    await save({ ...OFF, description: 'Casa' })
    expect(await stored()).toEqual([['monthly', '2026-10', '2026-12', -200000]])
    await save({ startMonth: '2026-12' }, { ...at('2026-12'), today: '2027-03-28' })
    expect(await stored()).toEqual([['monthly', '2026-10', null, -200000]])
    expect((await overrideRows(id)).filter((o) => o.deleted).map((o) => o.month)).toEqual([
      '2027-01-01',
      '2027-02-01',
      '2027-03-01',
    ])
  })

  it('all ahead, leaves the one in the form', async () => {
    id = randomUUID()
    user = await ledgerUser('repeat-ahead')
    await createEntry(user.scope, id, fields())
    await save({ ...OFF, startMonth: '2026-11' }, { ...at('2026-11'), today: '2026-10-01' })
    expect(await stored()).toEqual([['none', '2026-11', null, -200000]])
    // On again months later: nothing is made up of the ones in between.
    await save({ startMonth: '2026-11' })
    expect(await stored()).toEqual([['monthly', '2026-11', null, -200000]])
    expect(await overrideRows(id)).toMatchObject([{ month: '2026-12-01', deleted: true }])
  })

  it('into another, ends the old one and starts the new one after it', async () => {
    const yearly = { recurrence: 'yearly', amountCents: -300000 } as const
    await save({ ...yearly, startMonth: '2027-01' }, at('2027-01'))
    expect(await stored()).toEqual([
      ['monthly', '2026-10', '2026-12', -200000],
      ['yearly', '2027-01', null, -300000],
    ])
  })

  it('into another from the list of subscriptions, starts on the next date', async () => {
    await save({ repeatEvery: 2 })
    expect(await stored()).toEqual([
      ['monthly', '2026-10', '2026-12', -200000],
      ['monthly', '2027-02', null, -200000],
    ])
  })

  it('into another on the first one, is all the new rule', async () => {
    await save({ recurrence: 'yearly' }, at('2026-10'))
    expect(await stored()).toEqual([['yearly', '2026-10', null, -200000]])
  })
})
