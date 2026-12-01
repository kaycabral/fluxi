import type { Scope } from '@/features/spaces/core/space'

export type { Scope } from '@/features/spaces/core/space'

/**
 * The ownership columns of a row inserted in `scope`. RLS refuses any other
 * `user_id` than the session's (`auth.uid()`), and the composite
 * `(space_id, user_id)` foreign key any space of another user; reads filter by
 * `space_id`, and RLS keeps them to the session user.
 */
export const owned = (scope: Scope) => ({ user_id: scope.userId, space_id: scope.spaceId })
