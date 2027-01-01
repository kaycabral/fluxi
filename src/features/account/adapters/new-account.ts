import 'server-only'

import { cookies } from 'next/headers'

const NEW_ACCOUNT_COOKIE = 'fluxi_new_account'
const MINUTES = 10

/** Right after the first sign-in: tells the next page that this account was just born. */
export async function markNewAccount(createdAt: string): Promise<void> {
  if (Date.now() - Date.parse(createdAt) > MINUTES * 60_000) return
  const jar = await cookies()
  jar.set(NEW_ACCOUNT_COOKIE, '1', {
    httpOnly: true,
    maxAge: MINUTES * 60,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })
}

export async function isNewAccount(): Promise<boolean> {
  return (await cookies()).get(NEW_ACCOUNT_COOKIE) !== undefined
}

export async function forgetNewAccount(): Promise<void> {
  ;(await cookies()).delete(NEW_ACCOUNT_COOKIE)
}
