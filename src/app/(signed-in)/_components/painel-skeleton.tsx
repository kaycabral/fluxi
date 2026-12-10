import {
  GenericContentSkeleton,
  PainelShellSkeleton,
} from '@/app/(signed-in)/_components/painel-shell-skeleton'

/**
 * The painel while the session, the space and the sidebar load: the sidebar
 * as this browser left it (`ShellStateScript`, in the root layout's head) and the skeleton of the screen being opened. The
 * static shell of every painel address.
 */
export function PainelSkeleton() {
  return <PainelShellSkeleton />
}

/** A page's content while its data streams in, for the legacy screens. */
export function ContentSkeleton() {
  return <GenericContentSkeleton />
}
