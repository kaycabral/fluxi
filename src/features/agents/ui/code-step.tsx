'use client'

import { Button, Field, FieldDescription, FieldLabel, Input } from '@cbrl/design'
import Image from 'next/image'
import { useState } from 'react'
import type { Factor } from './second-factor'

/** The code of the authenticator app; the first time, how to set the app up. */
export function CodeStep({
  setup,
  pending,
  onBack,
  onCode,
}: {
  setup: Factor['setup']
  pending: boolean
  onBack: () => void
  onCode: (code: string) => void
}) {
  const [code, setCode] = useState('')
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        onCode(code)
      }}
    >
      {setup && (
        <div className="grid justify-items-center gap-3 text-sm">
          <p>
            Leia este código com um app autenticador (Google Authenticator, 1Password, Senhas da
            Apple…). É só nesta primeira vez.
          </p>
          <Image
            src={setup.qrCode}
            alt="Código para o app autenticador"
            width={176}
            height={176}
            unoptimized
            className="rounded-md bg-white p-2"
          />
          <p className="text-muted-foreground">
            Sem câmera? Digite no app:{' '}
            <code className="text-foreground break-all select-all">{setup.secret}</code>
          </p>
        </div>
      )}
      <Field>
        <FieldLabel htmlFor="second-factor">Código do app autenticador</FieldLabel>
        <Input
          id="second-factor"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
        />
        <FieldDescription>O Fluxi aberto em outros aparelhos vai pedir login.</FieldDescription>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" disabled={pending} onClick={onBack}>
          Voltar
        </Button>
        <Button type="submit" pending={pending} disabled={code.length < 6}>
          Confirmar
        </Button>
      </div>
    </form>
  )
}
