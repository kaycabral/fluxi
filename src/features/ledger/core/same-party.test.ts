import { describe, expect, it } from 'vitest'
import { isSameParty, partyIdentity } from './same-party'

const P = `p:${'a'.repeat(64)}`
const M = `m:${'b'.repeat(64)}`

describe('same party', () => {
  it('is unknown without a party key', () => {
    expect(partyIdentity({ partyKey: null, bankDescription: 'Pix enviado' })).toBeNull()
    expect(partyIdentity({ partyKey: 'x:1', bankDescription: 'Pix enviado' })).toBeNull()
  })

  it('is unknown for a merchant without a bank description to tell its shops apart', () => {
    expect(partyIdentity({ partyKey: M, bankDescription: null })).toBeNull()
  })

  it('matches a transfer party by its document alone', () => {
    const id = partyIdentity({ partyKey: P, bankDescription: 'Pix enviado' })!
    expect(isSameParty(id, { partyKey: P, bankDescription: 'Transferência' })).toBe(true)
    expect(
      isSameParty(id, { partyKey: `p:${'c'.repeat(64)}`, bankDescription: 'Pix enviado' }),
    ).toBe(false)
  })

  it('needs the same bank description for a merchant party (one CNPJ, many shops)', () => {
    const id = partyIdentity({ partyKey: M, bankDescription: 'PAG*Barbearia 01' })!
    expect(isSameParty(id, { partyKey: M, bankDescription: 'pag*barbearia 02' })).toBe(true)
    expect(isSameParty(id, { partyKey: M, bankDescription: 'PAG*Padaria' })).toBe(false)
  })

  it('never matches a name-alike without a key', () => {
    const id = partyIdentity({ partyKey: M, bankDescription: 'Netflix' })!
    expect(isSameParty(id, { partyKey: null, bankDescription: 'Netflix' })).toBe(false)
  })
})
