import { BrandMark } from '@/components/brand-mark'
import { FluxiBrand } from '@/components/fluxi-brand'
import { AuthLayout } from '@cbrl/design'

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthLayout brand={<FluxiBrand />} visual={<BrandMark className="size-40" />}>
      {children}
    </AuthLayout>
  )
}
