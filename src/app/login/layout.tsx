import { BrandLink } from '@/components/brand-link'
import { BrandMark } from '@/components/brand-mark'
import { AuthSplitScreen } from '@cbrl/design'

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthSplitScreen
      brand={<BrandLink href="/">Fluxi</BrandLink>}
      visual={<BrandMark className="size-40" />}
    >
      {children}
    </AuthSplitScreen>
  )
}
