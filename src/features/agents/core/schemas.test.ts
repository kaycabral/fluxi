import { expect, it } from 'vitest'
import { authorizationAnswerSchema, confirmedJustNow, ownerAskSchema } from './schemas'

it('only takes an answer to a request, with a level there is', () => {
  const answer = { authorizationId: 'nz254oms34exupputade2', access: 'read' }
  expect(authorizationAnswerSchema.safeParse(answer).success).toBe(true)
  expect(authorizationAnswerSchema.safeParse({ ...answer, access: null }).success).toBe(true)
  expect(authorizationAnswerSchema.safeParse({ ...answer, access: 'admin' }).success).toBe(false)
  expect(
    authorizationAnswerSchema.safeParse({ ...answer, authorizationId: '../user' }).success,
  ).toBe(false)
  expect(
    ownerAskSchema.safeParse({ ask: 'allow', clientId: '', name: 'A', access: 'read' }).success,
  ).toBe(false)
})

it('only takes a second factor typed just now', () => {
  const now = new Date('2026-12-15T15:00:00Z')
  const at = (minutes: number, method = 'totp') => ({
    aal: 'aal2',
    amr: [{ method, timestamp: now.getTime() / 1000 - minutes * 60 }],
  })
  expect(confirmedJustNow(at(1), now)).toBe(true)
  expect(confirmedJustNow(at(11), now)).toBe(false)
  expect(confirmedJustNow(at(1, 'oauth'), now)).toBe(false)
  expect(confirmedJustNow({ ...at(1), aal: 'aal1' }, now)).toBe(false)
  expect(confirmedJustNow({}, now)).toBe(false)
})
