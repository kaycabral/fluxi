/**
 * Password-login user of the LOCAL stack, created by `pnpm db:seed`. In dev the
 * Google button signs in as this user (Google OAuth does not run locally).
 */
export const DEV_USER = {
  email: 'dev@fluxi.local',
  password: 'fluxi-dev-password',
  displayName: 'Usuário Dev',
} as const
