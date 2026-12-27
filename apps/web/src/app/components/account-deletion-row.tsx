'use client'
// Story 8.17: the last row of Account, for every signed-in account.
import { useMemberSession } from '../../lib/use-web-session'
import { ACCOUNT_DELETION_PATH } from '../../lib/post-signin-destination'
import { useAccountDeletionStrings } from './account-deletion-parts'
import { NavRow } from './nav-row'

export function AccountDeletionRow() {
  const { strings } = useAccountDeletionStrings()
  const { owner } = useMemberSession()
  return owner ? (
    <div className="mt-5 border-t border-line">
      <NavRow
        href={ACCOUNT_DELETION_PATH}
        label={strings.row}
        testId="account-delete-row"
        last
      />
    </div>
  ) : null
}
