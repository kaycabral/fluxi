import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { EntryAccounts } from './account-mark'
import { sampleRefs } from './test-fixtures'

const refs = sampleRefs()
const [first] = refs.accounts
if (first === undefined) throw new Error('the fixture has accounts')
const entry = { kind: 'expense', accountId: first.id, toAccountId: null } as const

it('says which account only where the bank has more than one', () => {
  const alone = { banks: refs.banks, accounts: [first] }
  const view = render(<EntryAccounts entry={entry} data={alone} />)
  expect(screen.queryByText(first.name)).not.toBeInTheDocument()

  const two = { ...alone, accounts: [first, { ...first, id: 'other', name: 'Outra' }] }
  view.rerender(<EntryAccounts entry={entry} data={two} />)
  expect(screen.getByText(first.name)).toBeInTheDocument()
})

it('draws nothing for an account that is gone', () => {
  render(<EntryAccounts entry={entry} data={{ banks: refs.banks, accounts: [] }} />)
  expect(screen.queryByTitle(/./)).not.toBeInTheDocument()
})
