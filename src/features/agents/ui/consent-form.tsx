'use client'

import { answerAuthorizationAction } from '@/features/agents/adapters/actions/agents'
import { accessesFor, returnsTo, type AgentAccess } from '@/features/agents/core/access'
import { AuthCard, AuthPanel, Button } from '@cbrl/design'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { AccessChoice } from './access-choice'
import { CodeStep } from './code-step'
import { confirmCode, readyFactor, type Factor } from './second-factor'

const browseTo = (url: string) => window.location.assign(url)

function WhereItGoes({ uri }: { uri: string }) {
  return (
    <p className="text-muted-foreground text-sm">
      A resposta vai para <strong className="text-foreground">{returnsTo(uri)}</strong>. O Fluxi não
      verifica quem criou este agente: só continue se foi você que pediu a conexão agora.
    </p>
  )
}

/**
 * The same client was allowed before, and Supabase Auth would let it back in
 * without asking. Anyone can start a connection and send its link, so nothing
 * leaves here until the person says so.
 */
export function AllowedBefore({
  to,
  leave = browseTo,
}: {
  to: string
  leave?: (url: string) => void
}) {
  return (
    <AuthPanel
      title="Conectar de novo?"
      description="Você já autorizou este cadastro. A nova conexão terá a mesma permissão."
    >
      <AuthCard>
        <WhereItGoes uri={to} />
        <div className="grid grid-cols-2 gap-2">
          <Button asChild variant="outline">
            <Link href="/painel">Cancelar</Link>
          </Button>
          <Button type="button" onClick={() => leave(to)}>
            Conectar
          </Button>
        </div>
      </AuthCard>
    </AuthPanel>
  )
}

/**
 * "Conectar um agente": a program asks to act for the person in Fluxi. Its
 * name is only what it says of itself, so the page also says where the answer
 * goes and that no one checked it. Running the system takes the second factor.
 */
export function ConsentForm({
  authorizationId,
  name,
  redirectUri,
  email,
  leave = browseTo,
}: {
  authorizationId: string
  name: string
  redirectUri: string
  email: string
  leave?: (url: string) => void
}) {
  const offered = accessesFor(name)
  const [access, setAccess] = useState<AgentAccess>(offered[0])
  const [factor, setFactor] = useState<Factor | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const send = async (given: AgentAccess | null) => {
    const result = await answerAuthorizationAction({ authorizationId, access: given })
    if (result.ok) leave(result.redirectUrl)
    else setError(result.error)
  }
  const connect = () =>
    startTransition(async () => {
      setError(null)
      if (access !== 'operate') return send(access)
      const ready = await readyFactor()
      if (ready === null) setError('Não deu para pedir o código agora. Tente de novo.')
      setFactor(ready)
    })
  const confirm = (id: string, code: string) =>
    startTransition(async () => {
      setError(null)
      if (await confirmCode(id, code)) await send(access)
      else setError('Código incorreto ou vencido. Tente o próximo.')
    })
  const back = () => {
    setFactor(null)
    setError(null)
  }

  return (
    <AuthPanel
      title={`Conectar “${name}”?`}
      description={`Ele vai agir no Fluxi em seu nome (${email}).`}
    >
      <AuthCard>
        {factor === null && <AccessChoice offered={offered} value={access} onChange={setAccess} />}
        <WhereItGoes uri={redirectUri} />
        {error !== null && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        {factor === null ? (
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => startTransition(() => send(null))}
            >
              Recusar
            </Button>
            <Button type="button" pending={pending} onClick={connect}>
              Conectar
            </Button>
          </div>
        ) : (
          <CodeStep
            setup={factor.setup}
            pending={pending}
            onBack={back}
            onCode={(code) => confirm(factor.id, code)}
          />
        )}
      </AuthCard>
    </AuthPanel>
  )
}
