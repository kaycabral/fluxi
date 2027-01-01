import { SiteBrand } from '@cbrl/design'

import { BrandMark } from './brand-mark'

export function FluxiBrand() {
  return (
    <SiteBrand href="/" mark={<BrandMark />}>
      Fluxi
    </SiteBrand>
  )
}
