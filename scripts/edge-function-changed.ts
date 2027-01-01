// Decide whether a push to main must redeploy the `mcp` Edge Function.
//
//   pnpm exec tsx scripts/edge-function-changed.ts <base-sha> <head-sha>
//
// Its real inputs are its module graph (it is the app's own code), so the list
// comes from what builds it instead of a hand-kept path filter that drifts
// when an import changes. Plus the files that shape the bundle without being
// imported. Prints the decision and, on GitHub Actions, writes
// `deploy=true|false` to $GITHUB_OUTPUT. When the base is unknown (first push,
// workflow_dispatch), it deploys: never skip blindly.

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { buildMcp } from './build-mcp'

const AROUND = [
  'scripts/build-mcp.ts',
  'pnpm-lock.yaml',
  'supabase/config.toml',
  'supabase/functions/mcp/deno.json',
  'supabase/functions/mcp/index.ts',
]

function changedFiles(base: string, head: string): string[] {
  return execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function output(deploy: boolean, reason: string) {
  console.log(`${deploy ? 'deploy' : 'skip'}: ${reason}`)
  const out = process.env.GITHUB_OUTPUT
  if (out) appendFileSync(out, `deploy=${deploy}\n`)
}

async function main(base = '', head = 'HEAD') {
  if (base === '' || /^0+$/.test(base)) {
    output(true, 'no base commit to compare with')
    return
  }
  const inputs = new Set([...(await buildMcp({ write: false })), ...AROUND])
  const hits = changedFiles(base, head).filter((file) => inputs.has(file))
  if (hits.length > 0) output(true, `inputs of mcp changed: ${hits.join(', ')}`)
  else output(false, 'no input of mcp changed')
}

await main(...process.argv.slice(2))
