import { expect, it } from 'vitest'
import { bringAnswerSchema, connectRequestSchema, connectTokenSchema } from './connect'

const ITEM = '00000000-0000-4000-8000-000000000001'
const ACCESS = { clientId: ITEM, clientSecret: ' 0123456789abcdef ' }

it('takes what the app asks for, with the secret trimmed', () => {
  expect(connectRequestSchema.parse({ ask: 'token' })).toEqual({ ask: 'token' })
  expect(connectRequestSchema.parse({ ask: 'bring', access: ACCESS, itemId: ITEM })).toEqual({
    ask: 'bring',
    access: { clientId: ITEM, clientSecret: '0123456789abcdef' },
    itemId: ITEM,
  })
})

it('refuses a return address that is not https, a wrong code and a short secret', () => {
  const ok = (request: unknown) => connectRequestSchema.safeParse(request).success
  expect(ok({ ask: 'token', returnTo: 'https://example.com/back' })).toBe(true)
  expect(ok({ ask: 'token', returnTo: 'http://example.com/back' })).toBe(false)
  expect(ok({ ask: 'add', itemId: 'banco' })).toBe(false)
  expect(ok({ ask: 'bring', access: { ...ACCESS, clientSecret: 'x' }, itemId: ITEM })).toBe(false)
  expect(ok({ ask: 'remove', itemId: ITEM })).toBe(false)
})

it('reads the answers of the function', () => {
  expect(bringAnswerSchema.parse({ ok: false, error: 'no access' }).ok).toBe(false)
  expect(bringAnswerSchema.safeParse({ ok: false, error: 'boom' }).success).toBe(false)
  expect(connectTokenSchema.safeParse({ token: '' }).success).toBe(false)
})
