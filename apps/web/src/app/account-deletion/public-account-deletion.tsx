'use client'
// Story 8.17 AC15: the web address the app stores link to. It works signed out and with no app.
import Link from 'next/link'
import { ACCOUNT_DELETION_DEVELOPER, fillAccountDeletionText } from '@couture/utils'
import {
  ACCOUNT_DELETION_PATH,
  ACCOUNT_DELETION_SIGN_IN_HREF,
} from '../../lib/post-signin-destination'
import { useMemberSession } from '../../lib/use-web-session'
import {
  AccountDeletionFacts,
  DANGER_BUTTON_CLASS,
  useAccountDeletionStrings,
} from '../components/account-deletion-parts'
import { AppPage, APP_MAIN_NARROW_CLASS } from '../components/app-page'
import { AppTopBar } from '../components/app-top-bar'
import { LegalLinks } from '../components/legal-links'

export function PublicAccountDeletion() {
  const { strings } = useAccountDeletionStrings()
  const { status } = useMemberSession()
  return (
    <AppPage>
      <AppTopBar title={strings.publicTitle} parentHref="/" wrapTitle />
      <main id="main-content" tabIndex={-1} className={`${APP_MAIN_NARROW_CLASS} gap-5`}>
        <Link
          href={
            status === 'signed_out'
              ? ACCOUNT_DELETION_SIGN_IN_HREF
              : ACCOUNT_DELETION_PATH
          }
          data-testid="public-account-deletion-start"
          className={`${DANGER_BUTTON_CLASS} self-start`}
        >
          {strings.row}
        </Link>
        <p className="text-base text-ink">
          {fillAccountDeletionText(strings.publicIntro, {
            developer: ACCOUNT_DELETION_DEVELOPER,
          })}
        </p>
        <p className="text-base text-ink">{strings.publicHow}</p>
        <AccountDeletionFacts strings={strings} />
        <LegalLinks home className="border-t border-line pt-6" />
      </main>
    </AppPage>
  )
}
