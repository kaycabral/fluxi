import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./globals.css', () => ({}))
vi.mock('@cbrl/next/analytics', () => ({ WebAnalytics: () => <i aria-label="analytics" /> }))

const { default: RootLayout, viewport } = await import('./layout')

describe('root layout', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('renders the page in Portuguese', () => {
    const view = renderToStaticMarkup(<RootLayout>conteúdo</RootLayout>)
    expect(view).toContain('lang="pt-BR"')
    expect(view).toContain('conteúdo')
  })

  it('loads analytics only on production deployments', () => {
    expect(renderToStaticMarkup(<RootLayout>x</RootLayout>)).not.toContain('analytics')
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(renderToStaticMarkup(<RootLayout>x</RootLayout>)).toContain('analytics')
  })

  it('paints the browser chrome like the light and dark shell', () => {
    expect(viewport.themeColor).toEqual([
      { media: '(prefers-color-scheme: light)', color: '#ffffff' },
      { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
    ])
  })
})
