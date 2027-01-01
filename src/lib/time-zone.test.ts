import { describe, expect, it } from 'vitest'
import { DEFAULT_TIME_ZONE, timeZoneOf } from './time-zone'

describe('timeZoneOf', () => {
  it('keeps a known zone and falls back otherwise', () => {
    expect(timeZoneOf('America/Manaus')).toBe('America/Manaus')
    expect(timeZoneOf('Not/AZone')).toBe(DEFAULT_TIME_ZONE)
    expect(timeZoneOf(undefined)).toBe(DEFAULT_TIME_ZONE)
  })
})
