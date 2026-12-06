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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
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
