import { TIME_ZONE_COOKIE } from '@/lib/time-zone'
import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Wait until React has hydrated `locator`'s element. Pages stream in before
 * they hydrate, so the server HTML is visible while client handlers (like the
 * N shortcut) are not listening yet; acting then also makes React report a
 * hydration mismatch. React tags every hydrated DOM node with a `__reactFiber`
 * key, which this waits for.
 */
export async function expectHydrated(locator: Locator): Promise<void> {
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith('__reactFiber')),
      ),
    )
    .toBe(true)
}

/**
 * The requests that load `path` from now on, link prefetches aside: empty
 * while a screen changes on the client only. The first visit of a browser
 * reloads once to tell the server its time zone, so this sets it first (and
 * leaves the page freshly loaded).
 */
export async function pageLoadsOf(page: Page, path: string): Promise<string[]> {
  const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  await page
    .context()
    .addCookies([
      {
        name: TIME_ZONE_COOKIE,
        value: encodeURIComponent(timeZone),
        url: new URL(page.url()).origin,
      },
    ])
  await page.reload()
  const loads: string[] = []
  page.on('request', (request) => {
    const prefetch = request.headers()['next-router-prefetch'] !== undefined
    if (!prefetch && new URL(request.url()).pathname === path) loads.push(request.url())
  })
  return loads
}
