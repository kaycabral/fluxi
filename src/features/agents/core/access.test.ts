import { describe, expect, it } from 'vitest'
import { isAgentAccess, isSafeReturn, returnsTo } from './access'

describe('returnsTo', () => {
  it.each([
    ['http://127.0.0.1:4000/callback', 'um programa neste aparelho'],
    ['http://localhost/callback', 'um programa neste aparelho'],
    ['https://claude.ai/api/mcp/auth_callback', 'claude.ai'],
    ['https://claude.ai.evil.example/callback', 'claude.ai.evil.example'],
    ['cursor://anysphere/callback', 'anysphere'],
    ['app:/callback', 'app'],
    ['not an address', 'not an address'],
  ])('%s → %s', (uri, place) => {
    expect(returnsTo(uri)).toBe(place)
  })
})

describe('isSafeReturn', () => {
  it('never lets an address run as code here', () => {
    expect(isSafeReturn('javascript:alert(1)')).toBe(false)
    expect(isSafeReturn('data:text/html,x')).toBe(false)
    expect(isSafeReturn('nothing')).toBe(false)
    expect(isSafeReturn('https://claude.ai/callback?code=1')).toBe(true)
    expect(isSafeReturn('cursor://callback')).toBe(true)
  })
})

it('knows the three levels', () => {
  expect(['read', 'write', 'operate', 'admin', null].map(isAgentAccess)).toEqual([
    true,
    true,
    true,
    false,
    false,
  ])
})
