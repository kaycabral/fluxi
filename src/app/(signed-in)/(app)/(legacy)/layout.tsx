import { legacyScreensEnabled } from '@/lib/legacy-screens'
import { notFound } from 'next/navigation'

/** MVP screens, inside the app shell until each one is redone. Not in production (404 there). */
export default function LegacyLayout({ children }: { children: React.ReactNode }) {
  if (!legacyScreensEnabled()) notFound()
  return children
}
