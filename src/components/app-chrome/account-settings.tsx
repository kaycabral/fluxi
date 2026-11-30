'use client'

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  initials,
  SettingRow,
  SettingRowGroup,
} from '@cbrl/design'
import { useState } from 'react'

/*
 * Candidate for `@cbrl/design`: the standard "Account" section of the
 * settings modal (who is signed in and the session actions), like the Claude
 * app's. Presentation only: the app injects the sign-out handlers. Free of app
 * imports so it can move as is.
 */

export type SettingsAccount = {
  name: string | null
  email: string | null
  avatarUrl: string | null
}

export type AccountSettingsLabels = {
  signOut: string
  signOutTitle: string
  signOutDescription: string
  signOutEverywhere: string
  signOutEverywhereTitle: string
  signOutEverywhereDescription: string
}

const DEFAULT_LABELS: AccountSettingsLabels = {
  signOut: 'Sign out',
  signOutTitle: 'Sign out',
  signOutDescription: 'End the session on this device.',
  signOutEverywhere: 'Sign out everywhere',
  signOutEverywhereTitle: 'Sign out of all devices',
  signOutEverywhereDescription: 'End every session of this account, including this one.',
}

export function AccountSettings({
  account,
  onSignOut,
  onSignOutEverywhere,
  labels: labelsProp,
  children,
}: {
  account: SettingsAccount
  onSignOut: () => Promise<void> | void
  /** Omit to hide the "all devices" row. */
  onSignOutEverywhere?: () => Promise<void> | void
  labels?: Partial<AccountSettingsLabels>
  /** App-specific rows, between the identity and the session actions. */
  children?: React.ReactNode
}) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const [pending, setPending] = useState(false)
  const run = (action: () => Promise<void> | void) => () => {
    setPending(true)
    void Promise.resolve()
      .then(action)
      .finally(() => setPending(false))
  }

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <Avatar size="lg">
          {account.avatarUrl ? (
            <AvatarImage src={account.avatarUrl} alt={account.name ?? account.email ?? ''} />
          ) : null}
          <AvatarFallback>{initials(account.name, account.email)}</AvatarFallback>
        </Avatar>
        <div className="grid min-w-0 gap-0.5">
          {account.name ? <p className="truncate font-medium">{account.name}</p> : null}
          {account.email ? (
            <p className="text-muted-foreground truncate text-sm">{account.email}</p>
          ) : null}
        </div>
      </div>
      {children}
      <SettingRowGroup>
        <SettingRow title={labels.signOutTitle} description={labels.signOutDescription}>
          <Button variant="outline" size="sm" disabled={pending} onClick={run(onSignOut)}>
            {labels.signOut}
          </Button>
        </SettingRow>
        {onSignOutEverywhere ? (
          <SettingRow
            title={labels.signOutEverywhereTitle}
            description={labels.signOutEverywhereDescription}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={run(onSignOutEverywhere)}
            >
              {labels.signOutEverywhere}
            </Button>
          </SettingRow>
        ) : null}
      </SettingRowGroup>
    </div>
  )
}
