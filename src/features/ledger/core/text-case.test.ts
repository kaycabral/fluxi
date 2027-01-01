import { describe, expect, it } from 'vitest'
import { displayName, displayParty } from './text-case'

describe('displayName', () => {
  it.each([
    ['MERCADO CENTRAL LTDA', 'Mercado Central Ltda'],
    ['PADARIA E CONFEITARIA DO JOÃO', 'Padaria e Confeitaria do João'],
    ['PIX ENVIADO', 'Pix Enviado'],
    ['DA TERRA HORTIFRUTI', 'Da Terra Hortifruti'],
    ['PAG*LOJA 123', 'Pag*Loja 123'],
    // Acronyms: known ones, and what has no vowel.
    ['IPVA 2026', 'IPVA 2026'],
    ['APLICACAO CDB BTG', 'Aplicacao CDB BTG'],
    ['PAGAMENTO DAS', 'Pagamento DAS'],
    // Half shouted, as in what a bank glues to its own words.
    ['Pix enviado MARIA DA SILVA', 'Pix enviado Maria da Silva'],
    // Only a first capital is missing.
    ['mercado do bairro', 'Mercado do bairro'],
    ['123 milhas', '123 Milhas'],
    // Written by someone: stays.
    ['iFood', 'iFood'],
    ['Pix do João', 'Pix do João'],
    ['IPVA do carro', 'IPVA do carro'],
    ['Vitamina C', 'Vitamina C'],
    ['Plano TOP', 'Plano TOP'],
    ['', ''],
    ['123', '123'],
  ])('%s → %s', (text, shown) => {
    expect(displayName(text)).toBe(shown)
  })
})

describe('displayParty', () => {
  it('is a name whatever the case it came in', () => {
    expect(displayParty('MARIA DA SILVA')).toBe('Maria da Silva')
    expect(displayParty('maria da silva')).toBe('Maria da Silva')
    expect(displayParty('Maria da Silva')).toBe('Maria da Silva')
    expect(displayParty('iFood')).toBe('iFood')
  })
})
