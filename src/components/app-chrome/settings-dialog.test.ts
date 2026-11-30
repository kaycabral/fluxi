import { describe, expect, it } from 'vitest'
import { matchSections } from './settings-dialog'

const SECTIONS = [
  { key: 'geral', label: 'Geral', keywords: ['aparência', 'tema'] },
  { key: 'conexoes', label: 'Conexões', keywords: ['open finance'] },
  { key: 'regras', label: 'Regras', keywords: ['categoria'] },
] as const

const keys = (query: string) => matchSections(SECTIONS, query).map((s) => s.key)

describe('matchSections', () => {
  it('returns every section for an empty query', () => {
    expect(keys('  ')).toEqual(['geral', 'conexoes', 'regras'])
  })

  it('ignores case, accents and plurals, by word prefix', () => {
    expect(keys('APARENCIA')).toEqual(['geral'])
    expect(keys('conexão')).toEqual(['conexoes'])
    expect(keys('conexo')).toEqual(['conexoes'])
    expect(keys('regra')).toEqual(['regras'])
    expect(keys('categorias')).toEqual(['regras'])
  })

  it('needs every word to match', () => {
    expect(keys('open finance')).toEqual(['conexoes'])
    expect(keys('open tema')).toEqual([])
  })
})
