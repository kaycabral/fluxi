// Bundle the `mcp` Edge Function (supabase/functions/mcp/server.js).
//
//   pnpm mcp:build
//
// The server answers with the app's own adapters and use cases. Three of their
// imports only exist inside Next and get a stand-in: the session database
// (`@/lib/db` → the database of the call), `readBackend` and `server-only`.
// Everything else is the very same code, at the versions of pnpm-lock.yaml.

import { build } from 'esbuild'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ENTRY = 'src/features/agents/adapters/server.ts'
export const OUT = 'supabase/functions/mcp/server.js'

const STAND_INS: Record<string, string> = {
  '@/lib/db': 'src/features/agents/adapters/database.ts',
  '@cbrl/next/server': 'src/features/agents/adapters/backend-read.ts',
}

/** Bundles the function; the answer is every file of the repository in it. */
export async function buildMcp({ write = true } = {}): Promise<string[]> {
  const root = process.cwd()
  const { metafile } = await build({
    entryPoints: [ENTRY],
    outfile: OUT,
    write,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2023',
    conditions: ['import', 'module'],
    metafile: true,
    legalComments: 'none',
    logLevel: 'warning',
    plugins: [
      {
        name: 'stand-ins',
        setup(builder) {
          builder.onResolve({ filter: /^(@\/lib\/db|@cbrl\/next\/server)$/ }, (args) => {
            const file = STAND_INS[args.path]
            return file === undefined ? null : { path: path.join(root, file) }
          })
          builder.onResolve({ filter: /^server-only$/ }, () => ({
            path: 'server-only',
            namespace: 'empty',
          }))
          builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '' }))
          // Nothing of Next or React can be here: there is no session to read.
          builder.onResolve({ filter: /^(next|react)(\/|$)/ }, (args) => ({
            errors: [
              { text: `${args.path} cannot run in the mcp function (from ${args.importer})` },
            ],
          }))
        },
      },
    ],
  })
  return Object.keys(metafile.inputs).filter((file) => !file.includes('node_modules'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = await buildMcp()
  console.log(`${OUT}: ${files.length} modules of this repository`)
}
