// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { BANK_LOGOS, bankLogoSlug, bankLogoSrc } from './logo'

const DIR = join(process.cwd(), 'public', 'banks')

describe('bankLogoSlug', () => {
  it.each([
    ['BTG', 'btg-pactual'],
    ['BTG Pactual', 'btg-pactual'],
    ['BTG+', 'btg-pactual'],
    ['BTG Banking', 'btg-pactual'],
    ['BTG Empresas', 'btg-empresas'],
    ['btg empresas conta', 'btg-empresas'],
    ['BTG Investimentos', 'btg-pactual'],
    ['BTG Pactual Investimentos', 'btg-pactual'],
    ['Itaú', 'itau'],
    ['ITAU Click Múltiplo MC Plat', 'itau'],
    ['Itaú Empresas', 'itau'],
    ['Nubank', 'nubank'],
    ['Nu Empresas', 'nubank'],
    ['Nu Pagamentos S.A. - Instituição de Pagamento (Conta Pré-paga)', 'nubank'],
    ['Banco do Brasil', 'banco-do-brasil'],
    ['Banco Inter', 'inter'],
    ['iFood', 'ifood-beneficios'],
    ['iFood Benefícios', 'ifood-beneficios'],
    ['Banco Pan', 'pan'],
    ['Banco Safra', 'safra'],
    ['Caixa Econômica Federal', 'caixa'],
    ['Mercado Pago', 'mercado-pago'],
    ['C6 Bank', 'c6'],
    ['XP', 'xp'],
  ])('%s → %s', (name, slug) => {
    expect(bankLogoSlug(name)).toBe(slug)
  })

  it('does not match a prefix inside a word', () => {
    expect(bankLogoSlug('Nuvem')).toBeUndefined()
    expect(bankLogoSlug('Neonatal')).toBeUndefined()
    expect(bankLogoSlug('Carteira')).toBeUndefined()
    expect(bankLogoSlug('')).toBeUndefined()
  })

  it('builds the static path', () => {
    expect(bankLogoSrc('Itaú')).toBe('/banks/itau.webp')
    expect(bankLogoSrc('Vale Alimentação')).toBeUndefined()
  })
})

describe('public/banks', () => {
  it('has one file per slug', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.webp'))
    expect(files.toSorted()).toEqual(BANK_LOGOS.map((b) => `${b.slug}.webp`).toSorted())
  })

  it('holds only small square WebP images', async () => {
    for (const { slug } of BANK_LOGOS) {
      const file = readFileSync(join(DIR, `${slug}.webp`))
      expect(file.length).toBeLessThan(10_000)
      const { format, width, height } = await sharp(file).metadata()
      expect({ slug, format, width, height }).toEqual({
        slug,
        format: 'webp',
        width: 144,
        height: 144,
      })
    }
  })
})

describe('holder-suffixed names', () => {
  it('still resolves the logo of "<institution> Empresas"', () => {
    expect(bankLogoSlug('Nubank Empresas')).toBe('nubank')
    expect(bankLogoSlug('BTG Empresas')).toBe('btg-empresas')
    expect(bankLogoSlug('Itaú Empresas')).toBe('itau')
  })
})
