import { BrandMark } from '@/components/brand-mark'
import { FluxiBrand } from '@/components/fluxi-brand'
import { isOwner, readAuthorization } from '@/features/agents/adapters/agents.repo'
import { authorizationIdSchema } from '@/features/agents/core/schemas'
import { AllowedBefore, ConsentForm } from '@/features/agents/ui/consent-form'
import { getServerUser } from '@/lib/auth/server'
import { AuthLayout, AuthPanel, Button } from '@cbrl/design'
import { readBackend } from '@cbrl/next/server'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'

export const metadata: Metadata = {
  title: 'Conectar agente — Fluxi',
  robots: { index: false },
}

type SearchParams = Promise<{ authorization_id?: string | string[] }>

function NotAsked() {
  return (
    <AuthPanel
      title="Este pedido não vale mais"
      description="Ele expirou ou já foi respondido. Comece de novo pelo agente que você quer conectar."
    >
      <Button asChild variant="outline">
        <Link href="/painel">Ir para o Fluxi</Link>
      </Button>
    </AuthPanel>
  )
}

/**
 * Where Supabase Auth sends whoever connects an agent (`authorization_url_path`).
 * Agents are only for who runs Fluxi: to anyone else this page does not exist.
 */
export async function Consent({ searchParams }: { searchParams: SearchParams }) {
  await connection()
  const asked = authorizationIdSchema.safeParse((await searchParams).authorization_id)
  if (!asked.success) return <NotAsked />
  const user = await getServerUser()
  if (!user) {
    const here = `/oauth/consent?authorization_id=${asked.data}`
    redirect(`/login?next=${encodeURIComponent(here)}`)
  }
  const read = await readBackend(
    async () => ((await isOwner(user.id)) ? readAuthorization(user.id, asked.data) : 'stranger'),
    { label: 'agent authorization' },
  )
  const request = read.ok ? read.data : null
  if (request === 'stranger') notFound()
  if (request === null) return <NotAsked />
  if ('redirectUrl' in request) return <AllowedBefore to={request.redirectUrl} />
  return (
    <ConsentForm
      authorizationId={asked.data}
      name={request.name}
      redirectUri={request.returnsTo}
      email={request.email}
    />
  )
}

export default function ConsentPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthLayout brand={<FluxiBrand />} visual={<BrandMark className="size-40" />}>
      <Suspense fallback={null}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  )
}
