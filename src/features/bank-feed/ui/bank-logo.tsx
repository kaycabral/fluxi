'use client'

import { institutionColor } from '@/features/bank-feed/core/institution'
import { bankLogoSlug } from '@/features/bank-feed/core/logo'
import { Avatar, AvatarFallback, cn, initials } from '@cbrl/design'
import Image from 'next/image'
import { useState } from 'react'

type BankLogoProps = {
  /** Bank or institution name ("Itaú", "BTG Empresas", "Nu Pagamentos S.A."). */
  name: string
  /** Accessible name when it stands for more than the bank (one of its accounts). */
  label?: string
  /** `row`/`line`: beside the text of a row, or of a small line. */
  size?: keyof typeof SIZES
  className?: string
}

// The avatar sizes itself by `data-size`, which a plain `size-*` never wins over.
const SIZES = {
  default: { avatar: 'default', box: '', text: '' },
  lg: { avatar: 'lg', box: '', text: '' },
  sm: { avatar: 'sm', box: '', text: 'text-xs font-medium' },
  row: { avatar: 'sm', box: 'size-5!', text: 'text-[0.5625rem]! font-medium' },
  line: { avatar: 'sm', box: 'size-4!', text: 'text-[0.5rem]! font-medium' },
} as const

/**
 * A bank's avatar: its own app icon filling the circle, background
 * included (vendored in `public/banks/`, never a third-party CDN), or its initials in
 * the institution's deterministic color when the bank is unknown or the image
 * fails. The image is there from the first paint, not after Radix's
 * `AvatarImage` has seen it load: a select rebuilds its value each time it
 * opens and closes, and the logo would blink.
 */
export function BankLogo({ name, label = name, size = 'default', className }: BankLogoProps) {
  const slug = bankLogoSlug(name)
  const [failed, setFailed] = useState(false)
  const shown = slug !== undefined && !failed
  return (
    <Avatar
      size={SIZES[size].avatar}
      role="img"
      aria-label={label}
      data-bank-logo={shown ? slug : 'initials'}
      className={cn(SIZES[size].box, className)}
    >
      {shown ? (
        <Image
          src={`/banks/${slug}.webp`}
          alt=""
          width={144}
          height={144}
          unoptimized
          loading="eager"
          decoding="sync"
          onError={() => setFailed(true)}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <AvatarFallback className={cn(SIZES[size].text, institutionColor(name))}>
          {initials(name)}
        </AvatarFallback>
      )}
    </Avatar>
  )
}
