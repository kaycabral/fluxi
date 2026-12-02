'use client'

import { useGoogleSignIn } from '@/hooks/use-google-sign-in'
import { GoogleIcon, SocialButton } from '@cbrl/design'

export function SignInButton() {
  const { signIn, loading } = useGoogleSignIn()
  return (
    <div className="w-full max-w-xs">
      <SocialButton icon={<GoogleIcon />} onClick={() => void signIn()} disabled={loading}>
        {loading ? 'Conectando…' : 'Continuar com Google'}
      </SocialButton>
    </div>
  )
}
