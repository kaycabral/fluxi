'use server'

import { SESSION_EXPIRED } from '@/features/ledger/core/action-result'
import { getServerUser } from '@/lib/auth/server'
import { createSupabaseServerClient } from '@cbrl/supabase/server'
import { deleteAccount } from '../account.write'

export type DeleteAccountResult = { ok: true } | { ok: false; error: string }

const FAILED = 'Não foi possível excluir a conta. Tente de novo.'

/**
 * "Excluir conta" (LGPD): deletes the signed-in user and all their data, then
 * ends the session. Takes no input: the user id comes only from the verified
 * session JWT, so nobody can delete another account.
 */
export async function deleteAccountAction(): Promise<DeleteAccountResult> {
  const user = await getServerUser()
  if (user === null) return { ok: false, error: SESSION_EXPIRED }
  try {
    if (!(await deleteAccount(user.id))) return { ok: false, error: FAILED }
  } catch {
    return { ok: false, error: FAILED }
  }
  // The auth user is gone; drop the session cookies (local scope: no GoTrue call).
  const supabase = await createSupabaseServerClient()
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => undefined)
  return { ok: true }
}
