'use client'

import { useGoogleSignIn } from '@/hooks/use-google-sign-in'
import { AuthCard, AuthLegalNotice, AuthPanel, GoogleIcon, SocialButton } from '@cbrl/design'
import Link from 'next/link'
import { useEffect } from 'react'
import { toast } from 'sonner'

export type LoginFormProps = {
  next: string
  failed?: boolean
}

export function LoginForm({ next, failed = false }: LoginFormProps) {
  const { signIn, pending } = useGoogleSignIn(next)

  useEffect(() => {
    if (failed) toast.error('Não foi possível concluir o login. Tenta de novo.')
  }, [failed])

  return (
    <AuthPanel
      title="Entre na sua conta"
      description="Seu fluxo de caixa num lugar só."
      descriptionWide="Transações recorrentes, contas a pagar e o saldo ao longo dos meses num lugar só. Entre para continuar de onde parou."
    >
      <AuthCard
        footer={
          <AuthLegalNotice
            appName="Fluxi"
            termsHref="/termos"
            privacyHref="/privacidade"
            renderLink={({ href, ...link }) => <Link href={{ pathname: href }} {...link} />}
          />
        }
      >
        <SocialButton
          type="button"
          icon={<GoogleIcon />}
          onClick={() => void signIn()}
          disabled={pending}
        >
          {pending ? 'Conectando…' : 'Continuar com Google'}
        </SocialButton>
      </AuthCard>
    </AuthPanel>
  )
}
