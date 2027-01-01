import 'server-only'

import {
  addAccountSchema,
  archiveAccountSchema,
  createAccountSchema,
  createBankSchema,
  deleteAccountSchema,
  renameAccountSchema,
  updateAccountSchema,
  updateBankSchema,
} from '@/features/ledger/core/schemas'
import {
  createAccount,
  createBank,
  deleteUnusedAccount,
  renameAccount,
  setAccountArchived,
  updateAccount,
  updateBank,
} from './ledger.write'
import { write } from './use-case'

/** The banks and accounts of a space. */
export const accounts = {
  createBank: write(createBankSchema, ({ scope }, input) => createBank(scope, input)),
  updateBank: write(updateBankSchema, ({ scope }, input) => updateBank(scope, input)),
  create: write(createAccountSchema, ({ scope }, input) => createAccount(scope, input)),
  update: write(updateAccountSchema, ({ scope }, input) => updateAccount(scope, input)),
  rename: write(renameAccountSchema, ({ scope }, input) => renameAccount(scope, input)),
  /** One kept by hand, in a bank that exists or a new one. */
  add: write(addAccountSchema, async ({ scope }, { newBankName, ...account }) => {
    if (newBankName !== null) {
      const bank = await createBank(scope, { id: account.bankId, name: newBankName })
      if (!bank.ok) return bank
    }
    return createAccount(scope, account)
  }),
  archive: write(archiveAccountSchema, ({ scope }, input) => setAccountArchived(scope, input)),
  /** Only one with nothing in it. */
  delete: write(deleteAccountSchema, ({ scope }, { id }) => deleteUnusedAccount(scope, id)),
}
