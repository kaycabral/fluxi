'use client'

import {
  NO_RECENT_SPACES,
  rememberSpace,
  type RecentSpaces,
} from '@/features/spaces/core/space-switcher'
import { useSyncExternalStore } from 'react'
import { z } from 'zod'

const KEY = 'fluxi:recent-spaces'
const CHANGE_EVENT = 'fluxi:recent-spaces-changed'
const storedSchema = z.object({ shown: z.array(z.string()), used: z.array(z.string()) })

let cache: { raw: string | null; recent: RecentSpaces } = { raw: null, recent: NO_RECENT_SPACES }

/** The stored list; the same object while the stored text is the same. */
function snapshot(): RecentSpaces {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (raw === cache.raw) return cache.recent
    const parsed = raw === null ? null : storedSchema.safeParse(JSON.parse(raw))
    cache = { raw, recent: parsed?.success ? parsed.data : NO_RECENT_SPACES }
    return cache.recent
  } catch {
    // Storage blocked or not ours: no quick list.
    return NO_RECENT_SPACES
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(CHANGE_EVENT, onChange)
  }
}

/** Notes a switch from `currentId` to `id`, on this device only. */
export function rememberRecentSpace(
  spaces: readonly { id: string; name: string }[],
  currentId: string,
  id: string,
): void {
  try {
    const next = rememberSpace(snapshot(), spaces, currentId, id)
    window.localStorage.setItem(KEY, JSON.stringify(next))
    window.dispatchEvent(new Event(CHANGE_EVENT))
  } catch {
    // Storage blocked: the switch itself does not depend on it.
  }
}

/** The account menu's quick list of spaces. */
export function useRecentSpaces(): RecentSpaces {
  return useSyncExternalStore(subscribe, snapshot, () => NO_RECENT_SPACES)
}
