// Ledger reads through the Data API, signed in as real users of the LOCAL
// stack (`pnpm test:integration`): seeding, isolation between users and
// spaces (RLS + composite foreign keys), window loading and the constraints.
import { rows, type FluxiClient } from '@/db'
import { adminDb, anonDb, signUp, type TestUser } from '@/db/test-clients'
import { DEFAULT_BUDGET_GROUPS, DEFAULT_CATEGORY_GROUPS } from '@/features/ledger/core/defaults'
import { archiveSpace, resolveScope } from '@/features/spaces/adapters/space.repo'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { rejection } from './ledger.db-fixtures'
import {
  listAccounts,
  listBanks,
  listBudgetGroups,
  listBudgetVersions,
  listCategories,
  listEntries,
  listEntryOverrides,
  listEntryParts,
  listTags,
  loadLedger,
} from './ledger.repo'
import { projectLedger } from './projection'

const WINDOW = { from: '2026-12', to: '2027-02' }

type Fixture = { bankId: string; checkingId: string; savingsId: string; entryId: string }

const owner = (scope: Scope) => ({ user_id: scope.userId, space_id: scope.spaceId })

/** A bank, two accounts, a split salary (January skipped) and a monthly transfer, as `db`. */
async function seedLedger(db: FluxiClient, scope: Scope, salaryCents: number): Promise<Fixture> {
  const bankId = randomUUID()
  const checkingId = randomUUID()
  const savingsId = randomUUID()
  const entryId = randomUUID()
  rows(
    await db
      .from('banks')
      .insert({ id: bankId, ...owner(scope), name: 'BTG' })
      .select('id'),
  )
  rows(
    await db
      .from('accounts')
      .insert(
        [
          {
            id: checkingId,
            ...owner(scope),
            bank_id: bankId,
            name: 'Conta',
            type: 'checking',
            opening_balance_cents: 100000,
          },
          { id: savingsId, ...owner(scope), bank_id: bankId, name: 'Reserva', type: 'investment' },
        ],
        { defaultToNull: false },
      )
      .select('id'),
  )
  const entry = {
    ...owner(scope),
    start_month: '2026-12-01',
    recurrence: 'monthly' as const,
    account_id: checkingId,
  }
  rows(
    await db
      .from('entries')
      .insert(
        [
          {
            ...entry,
            id: entryId,
            kind: 'income',
            description: 'Salário',
            amount_cents: salaryCents,
            day: 5,
            tags: ['trabalho'],
          },
          {
            ...entry,
            kind: 'transfer',
            description: 'Reserva',
            amount_cents: -10000,
            to_account_id: savingsId,
            day: 25,
          },
        ],
        { defaultToNull: false },
      )
      .select('id'),
  )
  rows(
    await db
      .from('entry_parts')
      .insert(
        [
          {
            ...owner(scope),
            entry_id: entryId,
            label: 'Adiantamento',
            bps: 4000,
            day: 20,
            sort: 0,
          },
          {
            ...owner(scope),
            entry_id: entryId,
            label: 'Saldo',
            bps: 6000,
            day: 5,
            next_month: true,
            sort: 1,
          },
        ],
        { defaultToNull: false },
      )
      .select('id'),
  )
  rows(
    await db
      .from('entry_overrides')
      .insert({ ...owner(scope), entry_id: entryId, month: '2027-01-01', skipped: true })
      .select('entry_id'),
  )
  return { bankId, checkingId, savingsId, entryId }
}

let ana: TestUser
let bia: TestUser
let anaLedger: Fixture
let biaLedger: Fixture

beforeEach(async () => {
  ana = await signUp('ana')
  bia = await signUp('bia')
  anaLedger = await seedLedger(ana.db, ana.scope, 1000000)
  biaLedger = await seedLedger(bia.db, bia.scope, 500000)
})

describe('default seeding (auth trigger)', () => {
  it('gives every new user the default budget groups, a first budget version, categories and settings', async () => {
    await expect(listBudgetGroups(bia.scope)).resolves.toEqual(
      DEFAULT_BUDGET_GROUPS.map(({ key, name, color, goal }, sort) => ({
        key,
        name,
        color,
        goal,
        sort,
        archived: false,
      })),
    )
    const versions = await listBudgetVersions(bia.scope)
    expect(versions).toHaveLength(1)
    expect(versions[0]?.targets).toEqual(
      Object.fromEntries(
        DEFAULT_BUDGET_GROUPS.filter((p) => p.targetBps > 0).map((p) => [p.key, p.targetBps]),
      ),
    )
    const expected = DEFAULT_CATEGORY_GROUPS.flatMap((g) =>
      g.names.map((name) => ({
        groupName: g.group,
        name,
        defaultBudgetGroup: g.defaultBudgetGroup,
        archived: false,
        emoji: g.emoji,
      })),
    )
    const seeded = await listCategories(bia.scope)
    expect(seeded.map(({ id: _id, ...rest }) => rest)).toEqual(expected)
    const settings = rows(
      await adminDb().from('user_settings').select('space_id').eq('user_id', bia.id),
    )
    expect(settings).toEqual([{ space_id: bia.scope.spaceId }])
  })

  it('is idempotent and per user', async () => {
    const healed = await bia.db.rpc('ensure_own_personal_space')
    expect(healed).toMatchObject({ data: bia.scope.spaceId, error: null })
    await expect(listBudgetGroups(bia.scope)).resolves.toHaveLength(DEFAULT_BUDGET_GROUPS.length)
    await expect(listBudgetVersions(bia.scope)).resolves.toHaveLength(1)
    const [anaCategories, biaCategories] = await Promise.all([
      listCategories(ana.scope),
      listCategories(bia.scope),
    ])
    expect(biaCategories).toHaveLength(anaCategories.length)
    expect(new Set([...anaCategories, ...biaCategories].map((c) => c.id)).size).toBe(
      anaCategories.length * 2,
    )
  })

  it('is not callable through the public API roles', async () => {
    const seed = await bia.db.rpc('seed_space_defaults', { sid: bia.scope.spaceId })
    expect(seed.error).not.toBeNull()
    const personal = await bia.db.rpc('ensure_personal_space', { uid: ana.id })
    expect(personal.error).not.toBeNull()
  })
})

describe('user isolation', () => {
  it('never returns another user’s rows from any query', async () => {
    const [anaLoaded, biaLoaded] = await Promise.all([
      loadLedger(ana.scope, WINDOW),
      loadLedger(bia.scope, WINDOW),
    ])
    const ids = (ledger: typeof anaLoaded) =>
      new Set([
        ...ledger.banks.map((r) => r.id),
        ...ledger.accounts.map((r) => r.id),
        ...ledger.categories.map((r) => r.id),
        ...ledger.entries.map((r) => r.id),
        ...ledger.parts.map((r) => r.id),
      ])
    const biaIds = ids(biaLoaded)
    expect([...ids(anaLoaded)].filter((id) => biaIds.has(id))).toEqual([])

    expect(anaLoaded.banks.map((b) => b.id)).toEqual([anaLedger.bankId])
    expect(anaLoaded.accounts.map((a) => a.id).sort()).toEqual(
      [anaLedger.checkingId, anaLedger.savingsId].sort(),
    )
    expect(anaLoaded.entries.map((e) => e.amountCents).sort()).toEqual([-10000, 1000000])
    expect(biaLoaded.entries.map((e) => e.amountCents).sort()).toEqual([-10000, 500000])
  })

  it('reads nothing of another user’s space even when asked for it', async () => {
    const forged = { userId: bia.id, spaceId: ana.scope.spaceId }
    await expect(loadLedger(forged, WINDOW)).resolves.toMatchObject({
      banks: [],
      accounts: [],
      categories: [],
      entries: [],
    })
  })

  it('lists each user’s own tags, distinct and sorted', async () => {
    rows(
      await ana.db
        .from('entries')
        .insert({
          ...owner(ana.scope),
          kind: 'expense',
          description: 'Passagem',
          amount_cents: -50000,
          account_id: anaLedger.checkingId,
          start_month: '2026-12-01',
          day: 10,
          recurrence: 'none',
          tags: ['viagem', 'Casamento', 'trabalho'],
        })
        .select('id'),
    )
    rows(
      await bia.db
        .from('entries')
        .update({ tags: ['só da Bia'] })
        .eq('space_id', bia.scope.spaceId)
        .select('id'),
    )
    expect(await listTags(ana.scope)).toEqual(['Casamento', 'trabalho', 'viagem'])
    expect(await listTags(bia.scope)).toEqual(['só da Bia'])
  })

  it('ignores foreign ids passed to the scoped queries', async () => {
    await expect(listEntryParts(ana.scope, [biaLedger.entryId])).resolves.toEqual([])
    await expect(listEntryOverrides(ana.scope, [biaLedger.entryId], WINDOW)).resolves.toEqual([])
    await expect(listEntryParts(ana.scope, [])).resolves.toEqual([])
    await expect(listEntryOverrides(ana.scope, [], WINDOW)).resolves.toEqual([])
    await expect(listBanks({ userId: bia.id, spaceId: ana.scope.spaceId })).resolves.toEqual([])
    await expect(listAccounts({ userId: bia.id, spaceId: ana.scope.spaceId })).resolves.toEqual([])
  })

  it('refuses rows that point at another user’s rows', async () => {
    const error = await rejection(
      bia.db.from('entries').insert({
        ...owner(bia.scope),
        kind: 'expense',
        description: 'Invasão',
        amount_cents: -100,
        account_id: anaLedger.checkingId,
        start_month: '2026-12-01',
        day: 1,
        recurrence: 'none',
      }),
    )
    expect(error.code).toBe('23503')
    expect(error.message).toContain('entries_account_fk')
    const part = await rejection(
      bia.db
        .from('entry_parts')
        .insert({ ...owner(bia.scope), entry_id: anaLedger.entryId, label: 'x', bps: 1, day: 1 }),
    )
    expect(part.message).toContain('entry_parts_entry_fk')
  })

  it('refuses writing rows as another user', async () => {
    const error = await rejection(
      bia.db.from('banks').insert({ ...owner(ana.scope), name: 'Invasão' }),
    )
    expect(error.code).toBe('42501')
  })

  it('exposes nothing to the anonymous role', async () => {
    const anon = anonDb()
    for (const table of ['entries', 'accounts', 'categories'] as const) {
      const { error } = await anon.from(table).select('id').limit(1)
      expect(error?.code).toBe('42501')
    }
  })

  it('cascades a user’s ledger away with the auth user, leaving others intact', async () => {
    const { error } = await adminDb().auth.admin.deleteUser(ana.id)
    if (error) throw error
    expect(rows(await adminDb().from('entries').select('id').eq('user_id', ana.id))).toEqual([])
    await expect(listEntries(bia.scope, WINDOW)).resolves.toHaveLength(2)
  })
})

describe('space isolation', () => {
  let work: Scope

  beforeEach(async () => {
    work = { userId: ana.id, spaceId: randomUUID() }
    const created = await ana.db.rpc('create_space', {
      p_id: work.spaceId,
      p_name: 'Empresa',
      p_icon: 'briefcase',
    })
    expect(created).toMatchObject({ data: true, error: null })
  })

  it('seeds a new space with its own defaults', async () => {
    const groups = await listBudgetGroups(work)
    expect(groups.map((g) => [g.name, g.goal])).toEqual([
      ['Essencial', 'limit'],
      ['Conforto', 'limit'],
      ['Livre', 'limit'],
      ['Educação', 'limit'],
      ['Investimento', 'minimum'],
      ['Metas', 'minimum'],
    ])
    const versions = await listBudgetVersions(work)
    expect(versions).toHaveLength(1)
    expect(versions[0]?.targets).toEqual({
      essential: 5000,
      comfort: 1000,
      guilt_free: 1000,
      education: 500,
      investment: 2500,
    })
    const [personal, business] = await Promise.all([
      listCategories(ana.scope),
      listCategories(work),
    ])
    expect(business).toHaveLength(personal.length)
    expect(business.some((c) => personal.some((p) => p.id === c.id))).toBe(false)
    // No "Variável" any more: its former categories default to "Essencial".
    expect(business.find((c) => c.name === 'Petshop')?.defaultBudgetGroup).toBe('essential')
    expect(business.find((c) => c.name === 'Boleto')?.defaultBudgetGroup).toBe('essential')
  })

  it('never returns another space’s rows, and the other space never sees them', async () => {
    const mine = await seedLedger(ana.db, work, 777700)
    const [personal, business] = await Promise.all([
      loadLedger(ana.scope, WINDOW),
      loadLedger(work, WINDOW),
    ])
    expect(business.accounts.map((a) => a.id).sort()).toEqual(
      [mine.checkingId, mine.savingsId].sort(),
    )
    expect(business.entries.map((e) => e.amountCents).sort()).toEqual([-10000, 777700])
    expect(personal.accounts.map((a) => a.id)).not.toContain(mine.checkingId)
    expect(personal.entries.map((e) => e.id)).not.toContain(mine.entryId)
    await expect(listEntryParts(ana.scope, [mine.entryId])).resolves.toEqual([])
  })

  it('refuses every reference across spaces of the same user', async () => {
    const mine = await seedLedger(ana.db, work, 100)
    const [category] = await listCategories(ana.scope)
    const base = {
      ...owner(work),
      kind: 'expense' as const,
      description: 'Cruzado',
      amount_cents: -100,
      account_id: mine.checkingId,
      start_month: '2026-12-01',
      day: 1,
      recurrence: 'none' as const,
    }
    const insert = async (patch: Record<string, string | null>) =>
      (await rejection(ana.db.from('entries').insert({ ...base, ...patch }))).message
    expect(await insert({ account_id: anaLedger.checkingId })).toContain('entries_account_fk')
    expect(await insert({ kind: 'transfer', to_account_id: anaLedger.savingsId })).toContain(
      'entries_to_account_fk',
    )
    expect(await insert({ category_id: category?.id ?? null })).toContain('entries_category_fk')
    rows(
      await ana.db
        .from('budget_groups')
        .insert({ ...owner(ana.scope), key: 'p_personal', name: 'Só pessoal', color: 'slate' })
        .select('key'),
    )
    expect(await insert({ budget_group: 'p_personal' })).toContain('entries_budget_group_fk')
    const part = await rejection(
      ana.db
        .from('entry_parts')
        .insert({ ...owner(work), entry_id: anaLedger.entryId, label: 'x', bps: 1, day: 1 }),
    )
    expect(part.message).toContain('entry_parts_entry_fk')
    const bank = await rejection(
      ana.db
        .from('accounts')
        .insert({ ...owner(work), bank_id: anaLedger.bankId, name: 'x', type: 'checking' }),
    )
    expect(bank.message).toContain('accounts_bank_fk')
  })

  it('refuses a row whose space belongs to another user', async () => {
    const error = await rejection(
      adminDb().from('banks').insert({ user_id: bia.id, space_id: work.spaceId, name: 'Invasão' }),
    )
    expect(error.code).toBe('23503')
    expect(error.message).toContain('banks_space_fk')
  })

  it('resolves a forged, archived or missing space to the user’s own personal space', async () => {
    await expect(resolveScope(ana.id, work.spaceId)).resolves.toMatchObject(work)
    await expect(resolveScope(ana.id, bia.scope.spaceId)).resolves.toMatchObject(ana.scope)
    await expect(resolveScope(ana.id, undefined)).resolves.toMatchObject(ana.scope)
    await expect(resolveScope(ana.id, 'not-a-uuid')).resolves.toMatchObject(ana.scope)
    expect(await archiveSpace(ana.id, work.spaceId)).toBe(true)
    await expect(resolveScope(ana.id, work.spaceId)).resolves.toMatchObject(ana.scope)
    // The personal space can never be archived, and another user's never by Ana.
    expect(await archiveSpace(ana.id, ana.scope.spaceId)).toBe(false)
    expect(await archiveSpace(ana.id, bia.scope.spaceId)).toBe(false)
  })
})

describe('loading a window', () => {
  it('maps rows to the core types with months and cents', async () => {
    const ledger = await loadLedger(ana.scope, WINDOW)
    expect(ledger.entries.find((e) => e.id === anaLedger.entryId)).toEqual({
      id: anaLedger.entryId,
      kind: 'income',
      description: 'Salário',
      amountCents: 1000000,
      accountId: anaLedger.checkingId,
      toAccountId: null,
      categoryId: null,
      budgetGroup: null,
      tags: ['trabalho'],
      startMonth: '2026-12',
      day: 5,
      recurrence: 'monthly',
      repeatEvery: 1,
      monthBy: 'day',
      installments: null,
      endMonth: null,
      fromBank: false,
      merchantName: null,
      counterpartyName: null,
      bankDescription: null,
    })
    expect(ledger.parts.map((p) => [p.label, p.bps, p.nextMonth])).toEqual([
      ['Adiantamento', 4000, false],
      ['Saldo', 6000, true],
    ])
    expect(ledger.overrides).toEqual([
      {
        entryId: anaLedger.entryId,
        month: '2027-01',
        amountCents: null,
        day: null,
        skipped: true,
        deleted: false,
      },
    ])
  })

  it('leaves out entries that cannot land in the window', async () => {
    const base = {
      ...owner(ana.scope),
      kind: 'expense' as const,
      amount_cents: -100,
      account_id: anaLedger.checkingId,
      day: 1,
    }
    rows(
      await ana.db
        .from('entries')
        .insert(
          [
            {
              ...base,
              description: 'Antiga',
              start_month: '2026-01-01',
              recurrence: 'monthly',
              end_month: '2026-10-01',
            },
            { ...base, description: 'Única antiga', start_month: '2026-06-01', recurrence: 'none' },
            { ...base, description: 'Futura', start_month: '2027-03-01', recurrence: 'none' },
            {
              ...base,
              description: 'Termina no mês anterior',
              start_month: '2026-01-01',
              recurrence: 'monthly',
              end_month: '2026-11-01',
            },
          ],
          { defaultToNull: false },
        )
        .select('id'),
    )
    const descriptions = (await listEntries(ana.scope, WINDOW)).map((e) => e.description)
    expect(descriptions.sort()).toEqual(['Reserva', 'Salário', 'Termina no mês anterior'])
  })

  it('reads every entry past the Data API page size', async () => {
    const many = Array.from({ length: 1005 }, (_, i) => ({
      ...owner(ana.scope),
      kind: 'expense' as const,
      description: `Compra ${i}`,
      amount_cents: -1,
      account_id: anaLedger.checkingId,
      start_month: '2026-12-01',
      day: 1,
      recurrence: 'none' as const,
    }))
    rows(await ana.db.from('entries').insert(many, { defaultToNull: false }).select('id'))
    await expect(listEntries(ana.scope, WINDOW)).resolves.toHaveLength(1007)
  })

  it('projects balances from the opening balances over every entry', async () => {
    const { months } = await projectLedger(ana.scope, { from: '2027-01', to: '2027-02' })
    expect(months.map((m) => m.month)).toEqual(['2027-01', '2027-02'])
    // Dec: +400000 advance, -10000 transfer. Jan (skipped): +600000 rest of Dec, -10000.
    expect(months[0]?.openingBalances).toEqual({
      [anaLedger.checkingId]: 490000,
      [anaLedger.savingsId]: 10000,
    })
    expect(months[0]?.closingBalances).toEqual({
      [anaLedger.checkingId]: 1080000,
      [anaLedger.savingsId]: 20000,
    })
    expect(months[1]?.totals.incomeCents).toBe(400000)
  })

  it('accumulates the months before the window into its opening balances', async () => {
    const { months } = await projectLedger(bia.scope, { from: '2027-02', to: '2027-02' })
    // Dec + Jan land before February: 100000 + 500000 salary − 2 × 10000 transfers.
    expect(months[0]?.openingBalances).toEqual({
      [biaLedger.checkingId]: 580000,
      [biaLedger.savingsId]: 20000,
    })
  })
})

describe('check constraints', () => {
  const base = () => ({
    ...owner(ana.scope),
    description: 'x',
    amount_cents: -100,
    account_id: anaLedger.checkingId,
    start_month: '2026-12-01',
    day: 10,
  })

  it.each([
    [
      'transfer without destination',
      { kind: 'transfer', recurrence: 'none' },
      'entries_transfer_fields',
    ],
    [
      'income with a destination',
      { kind: 'income', recurrence: 'none', toAccount: true },
      'entries_transfer_fields',
    ],
    [
      'transfer with a budget group',
      { kind: 'transfer', recurrence: 'none', toAccount: true, budget_group: 'essential' },
      'entries_budget_group_expense_only',
    ],
    [
      'income with a budget group',
      { kind: 'income', recurrence: 'none', budget_group: 'essential' },
      'entries_budget_group_expense_only',
    ],
    [
      'installments without count',
      { kind: 'expense', recurrence: 'installments' },
      'entries_installments_valid',
    ],
    [
      'count without installments',
      { kind: 'expense', recurrence: 'monthly', installments: 3 },
      'entries_installments_valid',
    ],
    [
      'end month on a one-off',
      { kind: 'expense', recurrence: 'none', end_month: '2027-01-01' },
      'entries_end_month_valid',
    ],
    [
      'end before start',
      { kind: 'expense', recurrence: 'monthly', end_month: '2026-11-01' },
      'entries_end_month_valid',
    ],
    [
      'month not on the 1st',
      { kind: 'expense', recurrence: 'none', start_month: '2026-12-15' },
      'entries_start_month_first_day',
    ],
    [
      'zero amount',
      { kind: 'expense', recurrence: 'none', amount_cents: 0 },
      'entries_amount_nonzero',
    ],
    [
      'transfer entering its source account',
      { kind: 'transfer', recurrence: 'none', toAccount: true, amount_cents: 100 },
      'entries_transfer_negative',
    ],
    ['day 32', { kind: 'expense', recurrence: 'none', day: 32 }, 'entries_day_range'],
  ] as const)('rejects %s', async (_label, variant, constraint) => {
    const { toAccount, ...fields } = { toAccount: false, ...variant }
    const error = await rejection(
      ana.db
        .from('entries')
        .insert({ ...base(), ...fields, to_account_id: toAccount ? anaLedger.savingsId : null }),
    )
    expect(error.code).toBe('23514')
    expect(error.message).toContain(constraint)
  })

  it('rejects a transfer to the same account', async () => {
    const error = await rejection(
      ana.db.from('entries').insert({
        ...base(),
        kind: 'transfer',
        recurrence: 'none',
        to_account_id: anaLedger.checkingId,
      }),
    )
    expect(error.message).toContain('entries_transfer_fields')
  })

  it('rejects invalid parts, overrides and budget targets', async () => {
    const part = await rejection(
      ana.db
        .from('entry_parts')
        .insert({ ...owner(ana.scope), entry_id: anaLedger.entryId, label: 'x', bps: 0, day: 1 }),
    )
    expect(part.message).toContain('entry_parts_bps_range')
    const override = await rejection(
      ana.db.from('entry_overrides').insert({
        ...owner(ana.scope),
        entry_id: anaLedger.entryId,
        month: '2027-02-01',
        amount_cents: 0,
      }),
    )
    expect(override.message).toContain('entry_overrides_amount_nonzero')
    const target = await rejection(
      adminDb().from('budget_group_targets').update({ target_bps: 10001 }).eq('user_id', ana.id),
    )
    expect(target.message).toContain('budget_group_targets_bps_range')
  })

  it('keeps category names unique per space but not across users', async () => {
    const duplicate = await rejection(
      adminDb()
        .from('categories')
        .insert({ ...owner(ana.scope), group_name: 'Renda', name: 'Salário' }),
    )
    expect(duplicate.code).toBe('23505')
    expect(duplicate.message).toContain('categories_space_group_name_unique')
    for (const scope of [ana.scope, bia.scope]) {
      rows(
        await adminDb()
          .from('categories')
          .insert({ ...owner(scope), group_name: 'Renda', name: 'Freela' })
          .select('id'),
      )
    }
  })
})
