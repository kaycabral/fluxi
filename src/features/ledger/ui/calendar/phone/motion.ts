'use client'

import type { PhoneLevel } from '@/features/ledger/core/phone-calendar'
import { flushSync } from 'react-dom'

/*
 * Apple's moves between levels, on the elements themselves (transforms and
 * opacity only, so the compositor runs them):
 * - year ↔ month is a camera: the whole year grows around the tapped mini month
 *   until it is the month, one fading into the other;
 * - month ↔ day opens the month at the tapped week: what is above slides up
 *   until the week is the strip, what is below leaves by the bottom;
 * - another layout of the month slides the weeks to their new places.
 * What leaves the screen is a copy (`ghost`) laid over the live content: it
 * takes no touch, so a swipe right after a tap already moves the calendar.
 */

/** The box the levels change in, and what changes in it. */
const STAGE = '[data-phone-stage]'
const SCENE = '[data-phone-scene]'
const GHOST = 'data-phone-ghost'

const MOVE: KeyframeAnimationOptions = {
  duration: 420,
  easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
  fill: 'both',
}

type Box = {
  top: number
  left: number
  width: number
  height: number
  /** Height of one week in it. */
  row: number
}

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Scrollers stopped for a move that has not started. */
let halted = 0

/** Whether a move is about to start: where a scroller stands now is not where it stops. */
export function halting(): boolean {
  return halted > 0
}

/**
 * Stops the fling of `scroller` where it is, then runs `move`. An iPhone keeps
 * flinging over a scroll asked by the page; a scroller that cannot be scrolled
 * lets go. The first frame only draws that, so the move waits for the second.
 * A scrollbar that takes room (a mouse's) would go and come back, shaking the
 * rows; there is no fling to stop there.
 */
export function halt(scroller: HTMLElement, move: () => void): void {
  if (scroller.offsetWidth > scroller.clientWidth || scroller.offsetHeight > scroller.clientHeight)
    return move()
  scroller.style.overflow = 'hidden'
  halted += 1
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      scroller.style.overflow = ''
      halted -= 1
      move()
    }),
  )
}

type Move = (element: Element, frames: Keyframe[], options?: KeyframeAnimationOptions) => void
/** What a move is drawn with. */
type Stage = {
  element: HTMLElement
  scene: HTMLElement
  move: Move
  /** Lays a ghost over everything. */
  add: (ghost: Ghost) => HTMLElement
}

/** Ends whatever move is under way. */
let finish: (() => void) | null = null

/** Runs `update` (which must move from `from` to `to`, at once) as Apple's move around `date`. */
export function travel(from: PhoneLevel, to: PhoneLevel, date: string, update: () => void): void {
  finish?.()
  const element = document.querySelector<HTMLElement>(STAGE)
  const scene = document.querySelector<HTMLElement>(SCENE)
  if (!element || !scene || !('animate' in scene) || reducedMotion()) {
    update()
    return
  }

  const ghosts: HTMLElement[] = []
  const moves: Animation[] = []
  const stage: Stage = {
    element,
    scene,
    add: (ghost) => {
      element.append(ghost.element)
      ghost.restore()
      ghosts.push(ghost.element)
      return ghost.element
    },
    move: (moved, frames, options) => {
      moves.push(moved.animate(frames, { ...MOVE, ...options }))
    },
  }

  if (from === to) {
    const before = rowTops(scene)
    flushSync(update)
    slideRows(stage, before)
  } else {
    const before = boxOf(scene, pieceSelector(from, to, date))
    const old = ghostOf(scene)
    flushSync(update)
    const after = boxOf(scene, pieceSelector(to, from, date))
    if (before === null || after === null) fade(stage, old)
    else if (from === 'year' || to === 'year') zoom(stage, old, before, after)
    else if (to === 'day') open(stage, old, before, after)
    else close(stage, old, after, before)
  }

  const end = () => {
    if (finish !== end) return
    finish = null
    for (const animation of moves) animation.cancel()
    for (const ghost of ghosts) ghost.remove()
    scene.style.transformOrigin = ''
  }
  finish = end
  Promise.all(moves.map((animation) => animation.finished)).then(end, end)
}

/** Nothing in common on screen: one level fades into the other. */
function fade({ add, move }: Stage, old: Ghost) {
  move(add(old), [{ opacity: 1 }, { opacity: 0 }], { duration: 200 })
}

/** Year ↔ month: both grow (or shrink) together, the month over its mini month. */
function zoom({ scene, add, move }: Stage, old: Ghost, before: Box, after: Box) {
  const leaving = add(old)
  leaving.style.transformOrigin = scene.style.transformOrigin = '0 0'
  move(leaving, [
    { transform: 'none', opacity: 1 },
    { opacity: 0, offset: 0.45 },
    { transform: mapping(before, after), opacity: 0 },
  ])
  move(scene, [
    { transform: mapping(after, before), opacity: 0 },
    { opacity: 1, offset: 0.55 },
    { transform: 'none', opacity: 1 },
  ])
}

/** Month → day: the month opens under the tapped week, over the day. */
function open(stage: Stage, month: Ghost, week: Box, strip: Box) {
  const above = stage.add(month)
  halves(stage, [above, stage.add(ghostOf(above))], [week, strip])
}

/** Day → month: the month comes together under the week, over the day. */
function close(stage: Stage, day: Ghost, week: Box, strip: Box) {
  stage.add(day).style.background = 'var(--background)'
  const [above, below] = [ghostOf(stage.scene), ghostOf(stage.scene)]
  halves(stage, [stage.add(above), stage.add(below)], [week, strip], {
    direction: 'reverse',
    // Played backwards the curve is mirrored too: this is its mirror.
    easing: 'cubic-bezier(1, 0, 0.68, 0.28)',
  })
}

/** Two copies of the month, cut under `week`: one goes up until it is the `strip`, the other out. */
function halves(
  { element, move }: Stage,
  [above, below]: readonly [HTMLElement, HTMLElement],
  [week, strip]: readonly [Box, Box],
  options: KeyframeAnimationOptions = {},
) {
  const cut = week.top + week.height
  const rest = element.clientHeight - cut
  above.style.background = below.style.background = 'var(--background)'
  above.style.clipPath = `inset(0 0 ${rest}px 0)`
  below.style.clipPath = `inset(${cut}px 0 0 0)`
  move(
    above,
    [
      { transform: 'none', opacity: 1 },
      { opacity: 1, offset: 0.4 },
      { transform: `translateY(${strip.top - week.top}px)`, opacity: 0 },
    ],
    options,
  )
  move(below, [{ transform: 'none' }, { transform: `translateY(${rest}px)` }], options)
}

/** Where the piece `selector` is in the scene; null when it is not there. */
function boxOf(scene: HTMLElement, selector: string): Box | null {
  const piece = scene.querySelector(selector)
  if (piece === null) return null
  const { top, left, width, height } = piece.getBoundingClientRect()
  const origin = scene.getBoundingClientRect()
  // A mini month always has room for 6 weeks.
  const weeks = piece.matches('[data-phone-month]') ? piece.children.length : 6
  return {
    top: top - origin.top,
    left: left - origin.left,
    width,
    height,
    row: height / weeks,
  }
}

function pieceSelector(level: PhoneLevel, other: PhoneLevel, date: string): string {
  const month = date.slice(0, 7)
  if (level === 'year') return `[data-phone-mini="${month}"]`
  if (level === 'day') return '[data-phone-strip]'
  if (other === 'year') return `[data-phone-month="${month}"]`
  return `[data-phone-week]:has([data-phone-day="${date}"])`
}

/** Most the zoom may stretch what it scales, to keep the weeks of both sizes together. */
const MAX_STRETCH = 1.35

/** The transform (from the top left corner) that lays `from` over `to`, week over week. */
function mapping(from: Box, to: Box): string {
  const x = to.width / from.width
  const weeks = to.row / from.row
  const y = x * Math.min(MAX_STRETCH, Math.max(1 / MAX_STRETCH, weeks / x))
  return `translate(${to.left - from.left * x}px, ${to.top - from.top * y}px) scale(${x}, ${y})`
}

type Ghost = {
  element: HTMLElement
  /** Copies do not keep their scroll: call it once the ghost is in the page. */
  restore: () => void
}

/** A still, inert copy of `scene`, to lie over it. */
function ghostOf(scene: HTMLElement): Ghost {
  const element = document.importNode(scene, true)
  const originals = [scene, ...scene.querySelectorAll('*')]
  const copies = [element, ...element.querySelectorAll('*')]
  const scrolled = originals.flatMap((original, index) => {
    const copy = copies[index]
    const { scrollTop, scrollLeft } = original
    return copy === undefined || (scrollTop === 0 && scrollLeft === 0)
      ? []
      : [{ copy, scrollTop, scrollLeft }]
  })
  for (const copy of copies) {
    for (const name of copy.getAttributeNames()) {
      if (name === 'id' || name.startsWith('data-phone-')) copy.removeAttribute(name)
    }
  }
  element.setAttribute(GHOST, '')
  element.setAttribute('aria-hidden', 'true')
  element.inert = true
  return {
    element,
    restore: () => {
      for (const { copy, scrollTop, scrollLeft } of scrolled) {
        copy.scrollTop = scrollTop
        copy.scrollLeft = scrollLeft
      }
    },
  }
}

/** Where each week (and month name) of the scene is, by its key. */
function rowTops(scene: HTMLElement): Map<string, number> {
  return new Map(
    [...scene.querySelectorAll<HTMLElement>('[data-phone-row]')].map((row) => [
      row.dataset.phoneRow ?? '',
      row.getBoundingClientRect().top,
    ]),
  )
}

/** Every row slides from where it was; what is new just fades in. */
function slideRows({ scene, move }: Stage, before: ReadonlyMap<string, number>) {
  const rows = [...scene.querySelectorAll<HTMLElement>('[data-phone-row]')]
  if (rows.length === 0) move(scene, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 })
  for (const row of rows) {
    const was = before.get(row.dataset.phoneRow ?? '')
    if (was === undefined) move(row, [{ opacity: 0 }, { opacity: 1 }])
    else {
      const by = was - row.getBoundingClientRect().top
      move(row, [{ transform: `translateY(${by}px)` }, { transform: 'none' }])
    }
  }
}
