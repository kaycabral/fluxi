import { PainelNav } from '@/app/(signed-in)/_components/painel-nav'
import { Topbar } from '@/app/(signed-in)/_components/topbar'
import { Footer } from '@/components/footer'
import { legacyScreensEnabled } from '@/lib/legacy-screens'
import { notFound } from 'next/navigation'

/**
 * MVP screens, kept with their top navigation until each one moves to the new
 * layout. Not in production (404 there).
 */
export default function LegacyLayout({ children }: { children: React.ReactNode }) {
  if (!legacyScreensEnabled()) notFound()
  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col">
      <Topbar />
      <PainelNav />
      <div className="flex flex-1 flex-col">{children}</div>
      <Footer className="mt-12" />
    </div>
  )
}
