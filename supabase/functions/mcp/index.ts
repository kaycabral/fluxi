// Supabase Edge Function: Fluxi's MCP server.
// The agents call the same loaders and use cases as the app, which are written
// for the app's bundler (`@/` imports), so `scripts/build-mcp.ts` bundles them
// into `server.js` before this is served or deployed; it is not versioned.
// Who calls is checked inside (Supabase Auth's OAuth), not by the gateway.
import { handleMcpRequest } from './server.js'

// Given by the Supabase runtime; Deno has no types for it.
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

Deno.serve((request) =>
  handleMcpRequest(request, Deno.env.toObject(), {
    log: (line: string) => console.log(line),
    background: (work: Promise<unknown>) => EdgeRuntime.waitUntil(work),
  }),
)
