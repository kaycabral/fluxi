import { SIDEBAR_STATE_SCRIPT } from '@/app/(signed-in)/_components/sidebar-state'
import { CALENDAR_SKELETON_SCRIPT } from '@/features/ledger/ui/calendar/skeleton-state'
import { SHAPE_HINT_SCRIPT } from '@/features/ledger/ui/skeleton-shape-hint'
import { splashStartupImages } from '@/lib/pwa/splash-screens'
import { siteUrl } from '@/lib/site-url'
import { ThemeProvider, Toaster } from '@cbrl/design'
import { WebAnalytics } from '@cbrl/next/analytics'
import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: 'Fluxi — seu fluxo de caixa pessoal',
  description: 'Planeje o fluxo de caixa das suas finanças pessoais.',
  applicationName: 'Fluxi',
  appleWebApp: {
    capable: true,
    title: 'Fluxi',
    statusBarStyle: 'default',
    startupImage: splashStartupImages(),
  },
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'Fluxi',
    title: 'Fluxi — seu fluxo de caixa pessoal',
    description: 'Planeje o fluxo de caixa das suas finanças pessoais.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Fluxi — seu fluxo de caixa pessoal',
    description: 'Planeje o fluxo de caixa das suas finanças pessoais.',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
}

/**
 * Before the shell paints: the sidebar cookie onto `<html data-sidebar>` and
 * the remembered list sizes onto `<html data-skel-*>` (the static shell cannot
 * read the request; `<html>` already suppresses hydration warnings for
 * attributes set this way, as the theme does). In the root layout, rendered
 * once on the server: inside a Suspense fallback React re-renders it on the
 * client and warns that the script never runs there.
 */
function ShellStateScript() {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: [SIDEBAR_STATE_SCRIPT, SHAPE_HINT_SCRIPT, CALENDAR_SKELETON_SCRIPT].join(';'),
      }}
    />
  )
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <ShellStateScript />
      </head>
      <body className="antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          {children}
          <Toaster />
        </ThemeProvider>
        {/* Only production deployments on Vercel serve the analytics endpoint. */}
        {process.env.VERCEL_ENV === 'production' ? <WebAnalytics /> : null}
      </body>
    </html>
  )
}
