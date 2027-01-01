import { commitSha, cspDirectives, devOrigins, withSecurityHeaders } from '@cbrl/next/config'
import type { NextConfig } from 'next'

// Supabase project URL: production is https://<ref>.supabase.co; the local stack
// is http://127.0.0.1:54421. Storage public URLs live under it.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
  : null
const isLocalSupabase = supabaseUrl?.protocol === 'http:'
const supabaseOrigin = supabaseUrl ? supabaseUrl.origin : 'https://*.supabase.co'

/** Screens that left /painel for routes of their own (old links redirect). */
const SCREENS = [
  'transacoes',
  'orcamento',
  'objetivos',
  'a-pagar',
  'contas',
  'linha-do-tempo',
] as const

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  // Tailwind through Turbopack's loader, as create-next-app sets it up (no PostCSS).
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  // Served by /api/health so a smoke test can check which commit is live.
  env: { NEXT_PUBLIC_COMMIT_SHA: commitSha() },
  // 127.0.0.1 (Playwright), <hostname>.local and the machine's LAN IPv4s.
  allowedDevOrigins: devOrigins(),
  // The Next dev tools badge sits bottom right (dev only).
  devIndicators: { position: 'bottom-right' },
  // "Lançamentos" became "Transações": old links and bookmarks keep working.
  redirects: async () => [
    { source: '/painel/lancamentos', destination: '/transacoes', permanent: true },
    // The calendar became "Transações", which was a list of its own.
    ...['/calendario', '/painel/calendario'].map((source) => ({
      source,
      destination: '/transacoes',
      permanent: true,
    })),
    { source: '/recorrencias', destination: '/assinaturas', permanent: true },
    // Every screen used to live under /painel; now each is its own route.
    ...SCREENS.map((screen) => ({
      source: `/painel/${screen}/:path*`,
      destination: `/${screen}/:path*`,
      permanent: true,
    })),
    // The settings are a modal over the painel, addressed by the fragment; the
    // old pages redirect at the HTTP level so the browser loads the fragment.
    {
      source: '/painel/configuracoes',
      destination: '/painel#configuracoes/conexoes',
      permanent: true,
    },
    { source: '/painel/conexoes', destination: '/painel#configuracoes/conexoes', permanent: true },
    // The calendar lived at /painel: its old links (`/painel?modo=…`) go on to it,
    // query included. Not `conta`: it filters the dashboard now, and calendar links
    // always carried `modo`.
    ...['modo', 'data', 'mes'].map((key) => ({
      source: '/painel',
      has: [{ type: 'query' as const, key }],
      destination: '/transacoes',
      permanent: true,
    })),
  ],
  images: {
    // The local Supabase stack serves Storage from http://127.0.0.1:54421.
    // Next refuses to optimize images from private IPs (anti-SSRF), even when
    // allow-listed, so local runs serve them verbatim; production stays optimized.
    unoptimized: isLocalSupabase,
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' },
      // Google avatar (Supabase Auth keeps the Google `picture`).
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
      ...(supabaseUrl && isLocalSupabase
        ? ([{ protocol: 'http', hostname: supabaseUrl.hostname, port: supabaseUrl.port }] as const)
        : []),
    ],
  },
}

// The browser talks to Supabase (Auth). Google
// sign-in is a redirect (no popup/iframe), so no Google script or frame. The only
// frame is Pluggy's window ("Conectar banco"). The CSP is report-only for now; violations go to /api/csp-report.
export default withSecurityHeaders(nextConfig, {
  csp: cspDirectives({
    'connect-src': [supabaseOrigin],
    'frame-src': ['https://connect.pluggy.ai'],
  }),
  cspMode: 'report-only',
  reportPath: '/api/csp-report',
})
