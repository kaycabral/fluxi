import { describe, expect, it } from 'vitest'
import { newId } from './uuid'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newId', () => {
  it('uses crypto.randomUUID when the context has it', () => {
    expect(newId()).toMatch(V4)
  })

  it('builds a v4 UUID from random bytes outside secure contexts', () => {
    const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined })
    try {
      const ids = new Set(Array.from({ length: 20 }, newId))
      expect(ids.size).toBe(20)
      for (const id of ids) expect(id).toMatch(V4)
    } finally {
      if (original) Object.defineProperty(crypto, 'randomUUID', original)
      else Reflect.deleteProperty(crypto, 'randomUUID')
    }
  })
})
