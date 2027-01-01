import { addMonths, monthToDate, type Month } from '@/features/ledger/core/month'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { rows, type FluxiClient } from './client'
import type { Database } from './database.types'

/**
 * Demo ledger for the LOCAL dev user, shaped like the validated prototype
 * (BTG/Nubank/Flash, salary paid on two dates, recurring bills, a yearly
 * IPVA, a buffet paid over 12 months). Months are relative to `start` (the count
 * start), so the app always looks alive around "today". Local dev only.
 */
export async function seedDemoLedger(db: FluxiClient, scope: Scope, start: Month): Promise<void> {
  const owner = { user_id: scope.userId, space_id: scope.spaceId }
  const at = (offset: number) => monthToDate(addMonths(start, offset))
  const id = () => randomUUID()

  const btg = id()
  const nu = id()
  const flash = id()
  rows(
    await db
      .from('banks')
      .insert([
        { id: btg, ...owner, name: 'BTG Pactual', sort: 0 },
        { id: nu, ...owner, name: 'Nubank', sort: 1 },
        { id: flash, ...owner, name: 'Flash', sort: 2 },
      ])
      .select('id'),
  )
  const btgcc = id()
  const btgcard = id()
  const nucc = id()
  const flashva = id()
  rows(
    await db
      .from('accounts')
      .insert([
        {
          id: btgcc,
          ...owner,
          bank_id: btg,
          name: 'Conta corrente',
          type: 'checking',
          opening_balance_cents: 640000,
        },
        {
          id: btgcard,
          ...owner,
          bank_id: btg,
          name: 'Cartão Black',
          type: 'credit',
          opening_balance_cents: 0,
        },
        {
          id: nucc,
          ...owner,
          bank_id: nu,
          name: 'Conta',
          type: 'checking',
          opening_balance_cents: 120000,
        },
        {
          id: flashva,
          ...owner,
          bank_id: flash,
          name: 'Vale-alimentação',
          type: 'benefit',
          opening_balance_cents: 31000,
        },
      ])
      .select('id'),
  )

  const cats = rows(await db.from('categories').select('id, name').eq('space_id', scope.spaceId))
  const cat = (name: string) => {
    const found = cats.find((c) => c.name === name)
    if (found === undefined) throw new Error(`category not seeded: ${name}`)
    return found.id
  }

  type Row = Database['public']['Tables']['entries']['Insert']
  const base = (row: Omit<Row, 'user_id' | 'space_id' | 'id'> & { id?: string }): Row => ({
    id: row.id ?? id(),
    ...owner,
    // A bulk insert sends the union of every row's keys, so a key missing from
    // one row goes as null (not the column default): spell the default out.
    tags: [],
    ...row,
  })
  const entries: Row[] = [
    base({
      kind: 'income',
      description: 'Salário',
      category_id: cat('Salário'),
      account_id: btgcc,
      amount_cents: 1060000,
      day: 30,
      start_month: at(-3),
      end_month: at(-1),
      recurrence: 'monthly',
    }),
    base({
      kind: 'income',
      description: 'Salário (Adiantamento)',
      category_id: cat('Salário'),
      account_id: btgcc,
      amount_cents: 456000,
      day: 20,
      start_month: at(0),
      end_month: at(4),
      recurrence: 'monthly',
      tags: ['trabalho'],
    }),
    base({
      kind: 'income',
      description: 'Salário (Saldo)',
      category_id: cat('Salário'),
      account_id: btgcc,
      amount_cents: 684000,
      day: 5,
      start_month: at(1),
      end_month: at(5),
      recurrence: 'monthly',
      tags: ['trabalho'],
    }),
    base({
      kind: 'income',
      description: 'Salário (Adiantamento)',
      category_id: cat('Salário'),
      account_id: btgcc,
      amount_cents: 484000,
      day: 20,
      start_month: at(5),
      recurrence: 'monthly',
      tags: ['trabalho'],
    }),
    base({
      kind: 'income',
      description: 'Salário (Saldo)',
      category_id: cat('Salário'),
      account_id: btgcc,
      amount_cents: 726000,
      day: 5,
      start_month: at(6),
      recurrence: 'monthly',
      tags: ['trabalho'],
    }),
    base({
      kind: 'income',
      description: '13º salário',
      category_id: cat('Décimo terceiro'),
      account_id: btgcc,
      amount_cents: 780000,
      day: 18,
      start_month: at(0),
      recurrence: 'yearly',
      tags: ['trabalho'],
    }),
    base({
      kind: 'income',
      description: 'Vale-alimentação',
      category_id: cat('Benefícios'),
      account_id: flashva,
      amount_cents: 90000,
      day: 1,
      start_month: at(-3),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Financiamento do apartamento',
      category_id: cat('Financiamento de imóvel'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -245000,
      day: 10,
      start_month: at(-3),
      recurrence: 'monthly',
      tags: ['casa'],
    }),
    base({
      kind: 'expense',
      description: 'Mercado (VA)',
      category_id: cat('Supermercado e mercearia'),
      budget_group: 'essential',
      account_id: flashva,
      amount_cents: -90000,
      day: 6,
      start_month: at(-3),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Mercado complemento',
      category_id: cat('Supermercado e mercearia'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -30000,
      day: 20,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Luz',
      category_id: cat('Energia elétrica'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -26000,
      day: 15,
      start_month: at(-3),
      recurrence: 'monthly',
      tags: ['casa'],
    }),
    base({
      kind: 'expense',
      description: 'Internet',
      category_id: cat('Internet'),
      budget_group: 'essential',
      account_id: nucc,
      amount_cents: -12000,
      day: 15,
      start_month: at(-3),
      recurrence: 'monthly',
      tags: ['casa'],
    }),
    base({
      kind: 'expense',
      description: 'Plano de saúde',
      category_id: cat('Plano de saúde'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -39000,
      day: 8,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Academia',
      category_id: cat('Academia'),
      budget_group: 'comfort',
      account_id: nucc,
      amount_cents: -13000,
      day: 12,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Streaming',
      category_id: cat('Apps de música e vídeo'),
      budget_group: 'comfort',
      account_id: nucc,
      amount_cents: -13000,
      day: 12,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Restaurantes',
      category_id: cat('Restaurantes'),
      budget_group: 'guilt_free',
      account_id: btgcc,
      amount_cents: -75000,
      day: 1,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Curso de inglês',
      category_id: cat('Cursos de idiomas'),
      budget_group: 'education',
      account_id: btgcc,
      amount_cents: -38000,
      day: 10,
      start_month: at(0),
      end_month: at(11),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Fatura do cartão',
      category_id: cat('Cartão de crédito'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -240000,
      day: 12,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Aporte CDB',
      category_id: cat('Renda fixa'),
      budget_group: 'investment',
      account_id: btgcc,
      amount_cents: -220000,
      day: 21,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Aporte FIIs',
      category_id: cat('Renda variável'),
      budget_group: 'investment',
      account_id: btgcc,
      amount_cents: -90000,
      day: 21,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'income',
      description: 'Dividendos FIIs',
      category_id: cat('Dividendos'),
      account_id: btgcc,
      amount_cents: 26000,
      day: 15,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'transfer',
      description: 'Transferência para o Nubank',
      account_id: btgcc,
      to_account_id: nucc,
      amount_cents: -40000,
      day: 6,
      start_month: at(0),
      recurrence: 'monthly',
    }),
    base({
      kind: 'expense',
      description: 'Combustível do carro',
      category_id: cat('Combustível'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -35000,
      day: 25,
      start_month: at(-3),
      recurrence: 'monthly',
      tags: ['carro'],
    }),
    base({
      kind: 'expense',
      description: 'IPVA do carro',
      category_id: cat('IPVA e licenciamento'),
      budget_group: 'essential',
      account_id: btgcc,
      amount_cents: -62000,
      day: 15,
      start_month: at(1),
      recurrence: 'yearly',
      tags: ['carro'],
    }),
    base({
      kind: 'expense',
      description: 'Buffet do casamento',
      category_id: cat('Outros gastos'),
      budget_group: 'comfort',
      account_id: btgcc,
      amount_cents: -250000,
      day: 15,
      start_month: at(2),
      recurrence: 'monthly',
      end_month: at(13),
      tags: ['casamento'],
    }),
  ]
  rows(await db.from('entries').insert(entries).select('id'))
}
