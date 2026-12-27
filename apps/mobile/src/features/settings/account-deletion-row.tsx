// Story 8.17: the last member-facing row of Account, for every signed-in account.
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { router } from 'expo-router'
import { getAccountDeletionStrings } from '@couture/utils'
import { NavRow } from '@/src/components/nav-row'
import {
  mobileApplicationUserId,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'

export function AccountDeletionRow() {
  const { i18n } = useTranslation()
  const member = useSyncExternalStore(
    subscribeMobileApplicationUser,
    mobileApplicationUserId,
    mobileApplicationUserId
  )
  return member ? (
    <NavRow
      label={getAccountDeletionStrings(i18n.language).row}
      testID="account-delete-row"
      onPress={() => router.push('/settings-account-delete')}
    />
  ) : null
}
