import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TimeZoneProvider, useTimeZone } from './time-zone'

const refresh = vi.hoisted(() => vi.fn())
const router = vi.hoisted(() => ({ refresh: () => {} }))
router.refresh = refresh
vi.mock('next/navigation', () => ({ useRouter: () => router }))
const write = vi.hoisted(() => vi.fn())
vi.mock('@/lib/browser-cookie', () => ({ writeBrowserCookie: write }))

const device = Intl.DateTimeFormat().resolvedOptions().timeZone
const Zone = () => <p>{useTimeZone()}</p>

afterEach(() => vi.clearAllMocks())

describe('TimeZoneProvider', () => {
  it('remembers the device zone and renders again when the page used another', () => {
    const other = device === 'Asia/Tokyo' ? 'Europe/Lisbon' : 'Asia/Tokyo'
    const { rerender } = render(
      <TimeZoneProvider timeZone={other}>
        <Zone />
      </TimeZoneProvider>,
    )
    expect(screen.getByText(other)).toBeInTheDocument()
    expect(write).toHaveBeenCalledWith('fluxi_tz', device, { path: '/' })
    rerender(
      <TimeZoneProvider timeZone={other}>
        <Zone />
      </TimeZoneProvider>,
    )
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('leaves a page already in the device zone alone', () => {
    render(
      <TimeZoneProvider timeZone={device}>
        <Zone />
      </TimeZoneProvider>,
    )
    expect(refresh).not.toHaveBeenCalled()
  })
})
