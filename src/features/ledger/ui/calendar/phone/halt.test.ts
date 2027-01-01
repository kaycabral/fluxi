import { describe, expect, it, vi } from 'vitest'
import { halt, halting } from './motion'

function scroller(scrollbar: number): HTMLElement {
  const el = document.createElement('div')
  Object.defineProperties(el, {
    offsetWidth: { value: 300 + scrollbar },
    clientWidth: { value: 300 },
  })
  return el
}

describe('halt', () => {
  it('stops the fling before moving', async () => {
    const el = scroller(0)
    const move = vi.fn()
    halt(el, move)
    expect([el.style.overflow, halting(), move.mock.calls.length]).toEqual(['hidden', true, 0])
    await vi.waitFor(() => expect(move).toHaveBeenCalledOnce())
    expect([el.style.overflow, halting()]).toEqual(['', false])
  })

  it('never hides a scrollbar that takes room: the rows would shake', () => {
    const el = scroller(15)
    const move = vi.fn()
    halt(el, move)
    expect(move).toHaveBeenCalledOnce()
    expect([el.style.overflow, halting()]).toEqual(['', false])
  })
})
