/**
 * A v4 UUID for ids made in the browser. `crypto.randomUUID` only exists in
 * secure contexts (HTTPS, localhost), so the dev server opened over the LAN
 * (http://<ip>:3004 on a phone) falls back to `crypto.getRandomValues`, which
 * every context has.
 */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  // Version 4 and the RFC 4122 variant (8, 9, a or b).
  const variant = '89ab'.charAt(Number.parseInt(hex.charAt(16), 16) % 4)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
