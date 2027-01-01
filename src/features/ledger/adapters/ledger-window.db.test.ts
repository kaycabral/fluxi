// The windowed ledger (`ledger_window`, `ledger_open_bills`) against the whole
// one, through the Data API of the LOCAL stack: whatever month a window starts
// at, balances, totals and bills must match the full projection to the cent.
import { rows } from '@/db'
import { adminDb, anonDb, signUp } from '@/db/test-clients'
import { loadedFrom, nextBlockFrom, withBlock } from '@/features/ledger/core/history'
import { addMonths, monthToDate, type Month } from '@/features/ledger/core/month'
import type { Landing } from '@/features/ledger/core/occurrence'
import { groupPayables, payablesWindow, settledPayments } from '@/features/ledger/core/payments'
import type { MonthResult } from '@/features/ledger/core/projection'
import {
  EMPTY_SEARCH_QUERY,
  searchOccurrences,
  type SearchQuery,
} from '@/features/ledger/core/search'
import {
  createTimeline,
  ledgerOf,
  projectWindow,
  type LedgerData,
} from '@/features/ledger/core/view'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  loadLedgerBlock,
  loadLedgerWindow,
  loadOpenBills,
  searchLedger,
  similarText,
} from './ledger-window.repo'
import { ledgerUser, rejection, type LedgerUser } from './ledger.db-fixtures'
import { loadLedger } from './ledger.repo'

const TODAY = '2026-12-15'
const FIRST: Month = '2023-02'
const SINCE: readonly Month[] = ['2026-12', '2026-11', '2026-01', '2024-06', FIRST, '2020-01']

/** Same numbers on every run (Park–Miller), so a failure can be replayed. */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
}

/**
 * Four years of everything the rules know: spending, refunds, income, reversals and
 * transfers between active, archived and bank-connected accounts, on any day (29 to 31 too), planned
 * and from the bank, paid or not, plus series and overrides.
 */
async function seedYears(user: LedgerUser): Promise<void> {
  const next = random(20261223)
  const pick = <T>(values: readonly [T, ...T[]]): T =>
    values[Math.floor(next() * values.length)] ?? values[0]
  const own = { user_id: user.scope.userId, space_id: user.scope.spaceId }
  const db = adminDb()
  const [archivedId, connectedId] = [randomUUID(), randomUUID()]
  rows(
    await db
      .from('accounts')
      .insert(
        [
          { id: archivedId, name: 'Antiga', archived_at: '2025-01-01T00:00:00Z' },
          { id: connectedId, name: 'Conectada', archived_at: null },
        ].map((a) => ({
          ...own,
          ...a,
          bank_id: user.bankId,
          type: 'checking' as const,
          opening_balance_cents: 12345,
        })),
      )
      .select('id'),
  )
  const feedId = randomUUID()
  rows(
    await db
      .from('bank_feed_accounts')
      .insert({
        id: feedId,
        ...own,
        source: 'pluggy',
        external_id: randomUUID(),
        item_id: 'item',
        institution: 'BTG',
        name: 'Conta',
        type: 'BANK',
        subtype: 'CHECKING_ACCOUNT',
        balance_cents: 0,
        account_id: connectedId,
        mapping_source: 'manual',
        synced_at: '2026-12-15T00:00:00Z',
      })
      .select('id'),
  )

  const accounts = [user.accountId, user.otherAccountId, archivedId, connectedId] as const
  const otherThan = (id: string) => {
    const other = pick(accounts)
    return other === id ? accounts[(accounts.indexOf(other) + 1) % accounts.length] : other
  }
  const entries = Array.from({ length: 400 }, (_, i) => {
    const kind = pick(['expense', 'expense', 'expense', 'income', 'transfer'] as const)
    const accountId = pick(accounts)
    const recurrence = i % 20 === 0 ? pick(['monthly', 'yearly'] as const) : ('none' as const)
    const cents = 1 + Math.floor(next() * 500000)
    const refund = next() < 0.1
    const negative = kind === 'transfer' || (kind === 'expense') !== refund
    return {
      ...own,
      id: randomUUID(),
      kind,
      description: `Entry ${i}`,
      amount_cents: negative ? -cents : cents,
      account_id: accountId,
      to_account_id: kind === 'transfer' ? otherThan(accountId) : null,
      start_month: monthToDate(addMonths(FIRST, Math.floor(next() * 52))),
      day: 1 + Math.floor(next() * 31),
      recurrence,
    }
  })
  rows(await db.from('entries').insert(entries).select('id'))
  const plain = entries.filter((e) => e.recurrence === 'none')
  rows(
    await db
      .from('entry_overrides')
      .insert(
        entries
          .filter((_, i) => i % 15 === 0)
          .map((e, i) => ({
            ...own,
            entry_id: e.id,
            month: e.start_month,
            amount_cents: i % 3 === 0 ? -777 : null,
            day: i % 3 === 1 ? 28 : null,
            skipped: i % 3 === 2,
            deleted: i % 3 === 2,
          })),
      )
      .select('entry_id'),
  )
  const fromBank = plain.filter((e, i) => e.account_id === connectedId && i % 2 === 0)
  const transactions = fromBank.map((e) => ({
    ...own,
    id: randomUUID(),
    feed_account_id: feedId,
    external_id: randomUUID(),
    date: e.start_month,
    amount_cents: e.amount_cents,
    description: `Bank ${e.description}`,
    merchant_name: 'Mercado',
    status: 'POSTED',
    synced_at: '2026-12-15T00:00:00Z',
  }))
  rows(await db.from('bank_transactions').insert(transactions).select('id'))
  rows(
    await db
      .from('bank_entry_links')
      .insert(
        fromBank.map((e, i) => ({
          ...own,
          entry_id: e.id,
          bank_transaction_id: transactions[i]?.id ?? '',
        })),
      )
      .select('id'),
  )
  rows(
    await db
      .from('occurrence_payments')
      .insert(
        plain
          .filter((_, i) => i % 4 !== 0)
          .map((e) => ({ ...own, entry_id: e.id, month: e.start_month, paid_on: e.start_month })),
      )
      .select('id'),
  )
}

async function wholeLedger(scope: Scope): Promise<LedgerData> {
  const { connectedAccountIds, ...ledger } = await loadLedger(scope, {
    from: '1900-01',
    to: '9999-12',
  })
  return { ...ledger, feed: { connectedAccountIds, today: TODAY } }
}

async function windowed(scope: Scope, whole: LedgerData, since: Month): Promise<LedgerData> {
  const { connectedAccountIds, ...ledger } = await loadLedgerWindow(scope, since)
  return { ...whole, ...ledger, feed: { connectedAccountIds, today: TODAY } }
}

/** Same-day landings by id: a block joins in month order, not in creation order. */
const byDayAndId = (landings: Landing[]) =>
  [...landings].sort((a, b) => a.day - b.day || a.entry.id.localeCompare(b.entry.id))
const sameDaySorted = (months: MonthResult[]) =>
  months.map((m) => ({
    ...m,
    landings: byDayAndId(m.landings),
    counted: byDayAndId(m.counted),
  }))

describe('ledger windows', () => {
  let user: LedgerUser
  let whole: LedgerData
  beforeAll(async () => {
    user = await ledgerUser('window')
    await seedYears(user)
    whole = await wholeLedger(user.scope)
  })

  it.each(SINCE)('opens at %s with the same months as the whole ledger', async (since) => {
    const data = await windowed(user.scope, whole, since)
    const expected = projectWindow(whole, since, '2028-01')
    expect(projectWindow(data, since, '2028-01')).toEqual(expected)
    expect(
      createTimeline(data)
        .span(since, '2028-01')
        .filter((m) => m.month >= since),
    ).toEqual(expected)
  })

  it('leaves the plain past out, and only that', async () => {
    const { entries, history } = await loadLedgerWindow(user.scope, '2026-12')
    const ruled = new Set(whole.overrides.map((o) => o.entryId))
    expect(entries.map((e) => e.id)).toEqual(
      whole.entries
        .filter((e) => e.recurrence !== 'none' || ruled.has(e.id) || e.startMonth >= '2026-12')
        .map((e) => e.id),
    )
    expect(entries.length).toBeLessThan(whole.entries.length / 3)
    expect(history.first).toBe(whole.entries[0]?.startMonth)
  })

  it('walks back block by block to exactly the whole ledger', async () => {
    let data = await windowed(user.scope, whole, '2026-12')
    let blocks = 0
    for (;;) {
      const from = nextBlockFrom(data, '1900-01')
      if (from === null) break
      const before = data.history?.since ?? from
      const grown = withBlock(data, await loadLedgerBlock(user.scope, from, before))
      if (grown === null) throw new Error(`block ${from}..${before} does not fit`)
      data = grown
      blocks += 1
      expect(sameDaySorted(projectWindow(data, from, '2027-06'))).toEqual(
        sameDaySorted(projectWindow(whole, from, '2027-06')),
      )
    }
    expect(blocks).toBeGreaterThan(3)
    expect(loadedFrom(data, '1900-01')).toBe(true)
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
    expect([...data.entries].sort(byId)).toEqual([...whole.entries].sort(byId))
    const key = (p: { entryId: string; month: string }) => `${p.entryId} ${p.month}`
    // Each payment once.
    expect(data.payments.map(key).sort()).toEqual(whole.payments.map(key).sort())
  })

  it('refuses a block read after the ledger changed', async () => {
    const other = await ledgerUser('window-race')
    const own = { user_id: other.scope.userId, space_id: other.scope.spaceId }
    const id = randomUUID()
    rows(
      await adminDb()
        .from('entries')
        .insert({
          ...own,
          id,
          kind: 'expense',
          description: 'Old',
          amount_cents: -1000,
          account_id: other.accountId,
          start_month: '2026-08-01',
          day: 10,
          recurrence: 'none',
        })
        .select('id'),
    )
    const base = await wholeLedger(other.scope)
    const data = await windowed(other.scope, base, '2026-12')
    expect(withBlock(data, await loadLedgerBlock(other.scope, '2026-06', '2026-12'))).not.toBeNull()
    rows(await adminDb().from('entries').update({ amount_cents: -2000 }).eq('id', id).select('id'))
    expect(withBlock(data, await loadLedgerBlock(other.scope, '2026-06', '2026-12'))).toBeNull()
  })

  it('finds in the database exactly what the core finds in the whole ledger', async () => {
    // Its own ledger: the entries are given what the filters look at.
    const searcher = await ledgerUser('search')
    await seedYears(searcher)
    const seeded = await wholeLedger(searcher.scope)
    const categories = seeded.categories.slice(0, 3)
    const texts = ['Pão de Açúcar', 'Farmácia São João', 'Uber *Trip']
    await Promise.all(
      texts.map(async (description, i) => {
        const ids = seeded.entries
          .filter((e, n) => e.kind !== 'transfer' && n % 7 === i)
          .map((e) => e.id)
        rows(
          await adminDb()
            .from('entries')
            .update({ description, category_id: categories[i]?.id, tags: [`tag-${i}`, 'Ação'] })
            .in('id', ids)
            .select('id'),
        )
      }),
    )
    const raw = await wholeLedger(searcher.scope)
    // As the screens read it: what a connected account has yet to see is not paid.
    const connected = raw.feed.connectedAccountIds
    const all = { ...raw, payments: settledPayments(raw, connected, TODAY) }
    expect(all.payments.length).toBeLessThan(raw.payments.length)
    const account = (n: number) => all.accounts[n]?.id ?? ''
    const reais = (cents: number) => (Math.abs(cents) / 100).toFixed(2).replace('.', ',')
    const plain = all.entries.find(
      (e) => e.recurrence === 'none' && e.description.startsWith('Entry'),
    )
    if (plain === undefined) throw new Error('no plain entry')
    const cases: Partial<SearchQuery>[] = [
      {},
      { text: 'acucar' },
      { text: 'SAO farmacia' },
      { text: 'mercado' },
      { text: 'bank entry' },
      { text: categories[1]?.name },
      { text: 'acao tag-2' },
      { text: '*trip' },
      { text: 'nothing says this' },
      { text: reais(plain.amountCents) },
      { text: `entry R$ ${reais(plain.amountCents)}` },
      { text: String(Math.trunc(Math.abs(plain.amountCents) / 100)) },
      { text: '7,77' },
      { text: '12' },
      { kind: 'transfer' },
      { accounts: [account(0)] },
      { accounts: [account(1), account(2)], kind: 'expense' },
      { banks: [searcher.bankId] },
      { category: categories[0]?.id },
      { category: `g:${categories[0]?.groupName}` },
      { category: 'none' },
      { tag: 'tag-1' },
      { budgetGroup: 'essential' },
      { status: 'paid' },
      { status: 'unpaid' },
      { status: 'unpaid', from: '2027-02-01' },
      { status: 'unpaid', text: 'uber' },
      { from: '2024-03-10', to: '2024-08-20' },
      { from: '2026-12-16' },
      { to: '2023-06-30', status: 'unpaid' },
      { accounts: ['not-an-id'] },
      { origin: 'bank' },
      { origin: 'manual', kind: 'expense' },
    ]
    const listed = (data: LedgerData, query: SearchQuery) =>
      searchOccurrences(projectWindow(data, FIRST, '2028-01'), query, data).map(
        ({ landing: l, valueCents }) => `${l.month}-${l.day} ${l.entry.id} ${valueCents}`,
      )
    const results = await Promise.all(
      cases.map(async (patch) => {
        const query = { ...EMPTY_SEARCH_QUERY, ...patch }
        const found = await searchLedger(searcher.scope, query)
        expect(listed(ledgerOf(found, all, TODAY), query), JSON.stringify(patch)).toEqual(
          listed(all, query),
        )
        return found.entries.length
      }),
    )
    // The database filters: a search brings only what it found.
    expect(results[0]).toBe(all.entries.length)
    expect(results[1]).toBeLessThan(all.entries.length / 4)
    expect(results[8]).toBe(0)
    // A typo, and only that, comes back as the nearest word.
    expect(await similarText(searcher.scope, 'uber')).toBeNull()
    expect(await similarText(searcher.scope, 'ubar')).toBe('uber')
    expect(await similarText(searcher.scope, 'zzzzzzzz')).toBeNull()
  })

  it('lists the same bills as the whole ledger', async () => {
    const { from, to } = payablesWindow('2026-12')
    const bills = await loadOpenBills(user.scope, from, to)
    const groupsOf = (data: LedgerData) =>
      groupPayables(
        projectWindow(data, from, to).flatMap((m) => m.landings),
        data.payments,
        TODAY,
      )
    const groups = groupsOf({ ...whole, ...bills })
    expect(groups).toEqual(groupsOf(whole))
    expect(groups.find((g) => g.key === 'overdue')?.items.length).toBeGreaterThan(5)
  })

  it('shows nothing of another user, and nothing at all signed out', async () => {
    const stranger = await signUp('window-stranger')
    const spied = await loadLedgerWindow(
      { ...stranger.scope, spaceId: user.scope.spaceId },
      '2026-12',
    )
    expect(spied).toMatchObject({
      entries: [],
      overrides: [],
      payments: [],
      connectedAccountIds: [],
      history: { first: null, balances: [] },
    })
    const args = { p_space_id: user.scope.spaceId, p_from: '2026-12-01' }
    expect((await rejection(anonDb().rpc('ledger_window', args))).code).toBe('42501')
    expect(
      (await rejection(anonDb().rpc('ledger_open_bills', { ...args, p_to: '2027-01-01' }))).code,
    ).toBe('42501')
  })
})
