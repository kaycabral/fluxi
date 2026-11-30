'use client'

import { Avatar, AvatarFallback, AvatarImage, initials } from '@cbrl/design'
import { SettingsGroup, SettingsItem } from './settings-dialog'

/*
 * Candidate for `@cbrl/design`: the standard "Account" section of the
 * settings modal, as the Claude app lays it out — a profile group (photo,
 * name, e-mail). Signing out stays in the user menu, as in the Claude app.
 * Apps add their own groups as children. Free of app imports so it can move
 * as is.
 */

export type SettingsAccount = {
  name: string | null
  email: string | null
  avatarUrl: string | null
}

export type AccountSettingsLabels = {
  profile: string
  photo: string
  name: string
  email: string
}

const DEFAULT_LABELS: AccountSettingsLabels = {
  profile: 'Profile',
  photo: 'Profile photo',
  name: 'Name',
  email: 'E-mail',
}

export function AccountSettings({
  account,
  labels: labelsProp,
  children,
}: {
  account: SettingsAccount
  labels?: Partial<AccountSettingsLabels>
  /** App-specific groups, after the profile. */
  children?: React.ReactNode
}) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  return (
    <>
      <SettingsGroup title={labels.profile}>
        <SettingsItem label={labels.photo}>
          <Avatar size="lg">
            {account.avatarUrl ? (
              <AvatarImage src={account.avatarUrl} alt={account.name ?? account.email ?? ''} />
            ) : null}
            <AvatarFallback>{initials(account.name, account.email)}</AvatarFallback>
          </Avatar>
        </SettingsItem>
        {account.name ? (
          <SettingsItem label={labels.name}>
            <span className="text-muted-foreground truncate text-sm">{account.name}</span>
          </SettingsItem>
        ) : null}
        {account.email ? (
          <SettingsItem label={labels.email}>
            <span className="text-muted-foreground truncate text-sm">{account.email}</span>
          </SettingsItem>
        ) : null}
      </SettingsGroup>
      {children}
    </>
  )
}
