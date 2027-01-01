/**
 * `readBackend` of `@cbrl/next/server` inside the `mcp` function, which has no
 * Next: a read that fails fails the call, there is no page to degrade.
 */

export type BackendRead<T> = { ok: true; data: T } | { ok: false }

export async function readBackend<T>(read: () => Promise<T>): Promise<BackendRead<T>> {
  return { ok: true, data: await read() }
}
