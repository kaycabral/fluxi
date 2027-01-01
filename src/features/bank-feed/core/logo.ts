import { normalizeName } from './institution'

/**
 * The banks' own app icons (vendored in `public/banks/`, see its README) by
 * the names a bank goes by: the user's Fluxi bank names ("BTG", "Nu Empresas")
 * and the feed's institutions/account names ("Itaú Click", "Nu Pagamentos").
 * Most specific first (`btg empresas` before `btg`). Unknown → no logo.
 */
export const BANK_LOGOS: readonly { slug: string; aliases: readonly string[] }[] = [
  { slug: 'btg-empresas', aliases: ['btg pactual empresas', 'btg empresas', 'btg pj'] },
  { slug: 'btg-pactual', aliases: ['btg pactual', 'btg banking', 'btg+', 'btg'] },
  { slug: 'itau', aliases: ['itau unibanco', 'itau empresas', 'itau'] },
  { slug: 'nubank', aliases: ['nu pagamentos', 'nu empresas', 'nubank', 'nu pj', 'nu'] },
  { slug: 'ifood-beneficios', aliases: ['ifood'] },
  { slug: 'mercado-pago', aliases: ['mercado pago', 'mercadopago'] },
  { slug: '99pay', aliases: ['99pay', '99 pay'] },
  { slug: 'alelo', aliases: ['alelo'] },
  { slug: 'asaas', aliases: ['asaas'] },
  { slug: 'banco-do-brasil', aliases: ['banco do brasil', 'bb'] },
  { slug: 'banrisul', aliases: ['banrisul'] },
  { slug: 'bmg', aliases: ['bmg'] },
  { slug: 'bradesco', aliases: ['bradesco'] },
  { slug: 'brb', aliases: ['brb'] },
  { slug: 'bv', aliases: ['bv'] },
  { slug: 'c6', aliases: ['c6 bank', 'c6'] },
  { slug: 'caixa', aliases: ['caixa economica', 'caixa', 'cef'] },
  { slug: 'caju', aliases: ['caju'] },
  { slug: 'cora', aliases: ['cora'] },
  { slug: 'digio', aliases: ['digio'] },
  { slug: 'flash', aliases: ['flash'] },
  { slug: 'inter', aliases: ['intermedium', 'inter'] },
  { slug: 'neon', aliases: ['neon'] },
  { slug: 'nomad', aliases: ['nomad'] },
  { slug: 'pagbank', aliases: ['pagbank', 'pagseguro'] },
  { slug: 'pan', aliases: ['pan'] },
  { slug: 'picpay', aliases: ['picpay'] },
  { slug: 'pluxee', aliases: ['pluxee', 'sodexo'] },
  { slug: 'rico', aliases: ['rico'] },
  { slug: 'safra', aliases: ['safra'] },
  { slug: 'santander', aliases: ['santander'] },
  { slug: 'sicoob', aliases: ['sicoob'] },
  { slug: 'sicredi', aliases: ['sicredi'] },
  { slug: 'stone', aliases: ['stone'] },
  { slug: 'swile', aliases: ['swile'] },
  { slug: 'ticket', aliases: ['ticket'] },
  { slug: 'vr', aliases: ['vr beneficios', 'vr'] },
  { slug: 'wise', aliases: ['wise'] },
  { slug: 'xp', aliases: ['xp investimentos', 'xp banking', 'xp'] },
]

function startsWithWord(normalized: string, alias: string): boolean {
  if (!normalized.startsWith(alias)) return false
  const next = normalized.charAt(alias.length)
  return next === '' || !/[a-z0-9]/.test(next) || !/[a-z0-9]$/.test(alias)
}

/** Slug of the logo of a bank/institution name, `undefined` when unknown. */
export function bankLogoSlug(name: string): string | undefined {
  const n = normalizeName(name.trim()).replace(/^banco\s+(?!do brasil)/, '')
  return BANK_LOGOS.find((b) => b.aliases.some((a) => startsWithWord(n, a)))?.slug
}

/** Static path of the logo of a bank/institution name, `undefined` when unknown. */
export function bankLogoSrc(name: string): string | undefined {
  const slug = bankLogoSlug(name)
  return slug === undefined ? undefined : `/banks/${slug}.webp`
}
