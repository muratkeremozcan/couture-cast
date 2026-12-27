import { readStorage } from './browser-persistence'
import { webGuestPreviewStore } from './guest-preview'
import { GUEST_PREVIEW_SAVE_INTENT } from '@couture/utils'

export const ACCOUNT_DELETION_PATH = '/settings/account/delete'
/** Story 8.17: `/signin?next=account-deletion` is the only destination a link may ask for. */
export const ACCOUNT_DELETION_SIGN_IN_HREF = '/signin?next=account-deletion'
const DELETION_INTENT_KEY = 'couturecast.after-sign-in'

/**
 * Called when the sign-in page opens. The intent lives in this tab's storage because the Google
 * round trip leaves the page. Opening sign-in any other way drops it; a Google attempt that came
 * back without signing in (`google=`) keeps it for the next try.
 */
export function rememberSignInIntent(params: URLSearchParams): void {
  try {
    if (params.get('next') === 'account-deletion')
      window.sessionStorage.setItem(DELETION_INTENT_KEY, 'account-deletion')
    else if (!params.has('google')) clearSignInIntent()
  } catch {
    // Without storage the person lands on Home and opens Profile from there.
  }
}

export function clearSignInIntent(): void {
  try {
    window.sessionStorage.removeItem(DELETION_INTENT_KEY)
  } catch {
    // Nothing stored.
  }
}

export async function hasGuestLookSave() {
  const { state } = await webGuestPreviewStore().load()
  return state?.conversion?.intent === GUEST_PREVIEW_SAVE_INTENT
}

/**
 * Story 6.16 D7, D8 (shared with 6.17): a sign-in that came from the preview
 * (`from=preview`) with a stored carryover intent goes to the review step. Any other sign-in
 * deletes guest state, so a proposal left on a shared device never reaches whoever signs in
 * next. Email codes and Google use the same rule.
 */
export async function destinationAfterSignIn(fromPreview: boolean): Promise<string> {
  const deleting = readStorage('session', DELETION_INTENT_KEY) !== null
  clearSignInIntent()
  const store = webGuestPreviewStore()
  const snapshot = await store.load()
  if (fromPreview && snapshot.state?.conversion) return '/preview/continue'
  store.clear()
  await store.flush()
  return deleting ? ACCOUNT_DELETION_PATH : '/'
}
