import { getSupabaseBrowserClient } from '@cbrl/supabase/client'

/**
 * The second factor (an authenticator app, Supabase Auth's TOTP) of who lets an
 * agent run the system. It lives in the browser because the code raises the
 * session kept in its cookies, which the server then checks (`confirmedJustNow`).
 */

export type Factor = {
  id: string
  /** What the app reads to start giving codes; null = it already does. */
  setup: { qrCode: string; secret: string } | null
}

/** The person's authenticator, or a new one to set up; null = could not get it. */
export async function readyFactor(): Promise<Factor | null> {
  const mfa = getSupabaseBrowserClient()?.auth.mfa
  const factors = await mfa?.listFactors()
  if (!mfa || !factors?.data) return null
  const known = factors.data.totp[0]
  if (known) return { id: known.id, setup: null }
  // One left halfway would hold the name, and its QR code is not shown again.
  for (const { id } of factors.data.all) await mfa.unenroll({ factorId: id })
  const { data } = await mfa.enroll({ factorType: 'totp', friendlyName: 'Fluxi', issuer: 'Fluxi' })
  if (!data) return null
  // Supabase ends the image in a line break, which `next/image` refuses.
  return { id: data.id, setup: { qrCode: data.totp.qr_code.trim(), secret: data.totp.secret } }
}

export async function confirmCode(factorId: string, code: string): Promise<boolean> {
  const answer = await getSupabaseBrowserClient()?.auth.mfa.challengeAndVerify({ factorId, code })
  return answer?.error === null
}
