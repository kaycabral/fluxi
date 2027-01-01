import { safeNext } from '@cbrl/next'
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { LoginForm } from './_components/login-form'

export const metadata: Metadata = {
  title: 'Entrar — Fluxi',
}

type SearchParams = Promise<{ next?: string | string[]; error?: string | string[] }>

/** Signed-in visitors never get here: the proxy sends them on to `next`. */
export async function LoginEntry({ searchParams }: { searchParams: SearchParams }) {
  const { next, error } = await searchParams
  return <LoginForm next={safeNext(next, '/painel')} failed={error === 'auth'} />
}

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <LoginEntry searchParams={searchParams} />
    </Suspense>
  )
}
