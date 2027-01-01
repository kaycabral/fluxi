import { versionRoute } from '@cbrl/next/server'

// The build being served: the open page compares it with its own and offers to
// reload when a newer one was deployed (`NewVersionNotice`, signed-in layout).
export const GET = versionRoute(process.env.NEXT_PUBLIC_COMMIT_SHA)
