/** The token of who calls a function. Who it belongs to is for Supabase Auth to say. */

export function bearerOf(request: Request): string | null {
  return /^Bearer (\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1] ?? null
}

/** Only reads the claims: the token must have been verified. */
export function claimsOf(jwt: string): object {
  const payload = jwt.split('.')[1] ?? ''
  const claims: unknown = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')))
  return typeof claims === 'object' && claims !== null ? claims : {}
}

/** The agent (OAuth client) a verified token was given to; null = a session of the app. */
export function oauthClientOf(jwt: string): string | null {
  const claims = claimsOf(jwt)
  return 'client_id' in claims && typeof claims.client_id === 'string' ? claims.client_id : null
}
