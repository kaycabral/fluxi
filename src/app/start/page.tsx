import { getServerUser } from '@/lib/auth/server'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'

// Installed-app entry (`start_url`): never indexed, never in a sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/** Opens the app: the painel with a verified session, else the login back to it. */
export async function StartRedirect(): Promise<never> {
  await connection()
  const user = await getServerUser()
  redirect(user ? '/painel' : `/login?next=${encodeURIComponent('/painel')}`)
}

export default function StartPage() {
  return (
    <Suspense fallback={null}>
      <StartRedirect />
    </Suspense>
  )
}
