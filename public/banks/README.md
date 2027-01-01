# Bank logos

Each institution's own app icon (its App Store page), 144 × 144 WebP, served from here only to identify the bank of an account. The app never loads them from a CDN at runtime: that would tell a third party which banks a user has (and break the CSP). The trademarks belong to their institutions.

They fill the whole square, background included, because the app shows them in a circle (`BankLogo`). A few were redrawn from the institution's own symbol and color so they read at 16–40 px:

| File                    | Why                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `ifood-beneficios.webp` | The symbol on the brand's `#8F0340` (its site); the app icon has a curved wordmark |
| `pagbank.webp`          | The app icon carried an anniversary badge                                          |
| `safra.webp`            | The crest alone, larger                                                            |
| `santander.webp`        | The app icon carried a seasonal corner                                             |
| `ticket.webp`           | Scaled so its white border falls outside the circle                                |
| `xp.webp`               | Centered: the circle cut its letters                                               |

The mapping from bank names to these files lives in `src/features/bank-feed/core/logo.ts`. Adding one: a full-bleed square, 144 × 144 WebP, and its slug in `BANK_LOGOS` (the `logo.test.ts` suite checks every file here).
