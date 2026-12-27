// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
//
// Story 8.17 AC17: the deletion journey on one device (maestro/account-deletion/). The signed-in
// member deletes the account through the product UI and signs up again with the same address.
// scripts/run-story68-native.mjs owns the device, the codes and the isolated database; this module
// holds the order and what the databases must show, so its test needs no device.

export const ACCOUNT_DELETION_FLOWS = Object.freeze([
  'maestro/account-deletion/request-code.yaml',
  'maestro/account-deletion/confirm.yaml',
  'maestro/account-deletion/signup-request.yaml',
  'maestro/account-deletion/signup-finish.yaml',
])
const [REQUEST_CODE, CONFIRM, SIGNUP_REQUEST, SIGNUP_FINISH] = ACCOUNT_DELETION_FLOWS
export const NEW_ACCOUNT_BIRTHDATE = '1990-06-15'

/**
 * @param {{
 *   account: { email: string; appUserId: string }
 *   maestro: (flow: string, env?: Record<string, string>, secret?: string) => unknown
 *   freshCode: (email: string, since: number) => Promise<string>
 *   query: (text: string, values: string[]) => Promise<Record<string, unknown>[]>
 *   onDeleted: () => void
 * }} journey
 */
export async function runAccountDeletionJourney({
  account,
  maestro,
  freshCode,
  query,
  onDeleted,
}) {
  const { email, appUserId } = account
  maestro('maestro/story65/open-app.yaml')
  let since = Date.now()
  maestro(REQUEST_CODE)
  const code = await freshCode(email, since)
  maestro(CONFIRM, { MAESTRO_OTP: code }, code)
  onDeleted()

  const [request] = await query(
    'SELECT state FROM "AccountDeletionRequest" WHERE user_id = $1',
    [appUserId]
  )
  if (!request) throw new Error('account_deletion_request_missing')
  if ((await accountsOf(query, email)).length > 0)
    throw new Error('account_deletion_address_kept')

  since = Date.now()
  maestro(SIGNUP_REQUEST, { MAESTRO_EMAIL: email }, email)
  const signupCode = await freshCode(email, since)
  maestro(
    SIGNUP_FINISH,
    { MAESTRO_OTP: signupCode, MAESTRO_BIRTHDATE: NEW_ACCOUNT_BIRTHDATE },
    signupCode
  )
  const accounts = await accountsOf(query, email)
  if (accounts.length !== 1 || accounts[0].id === appUserId)
    throw new Error('account_deletion_new_account_required')
}

const accountsOf = (query, email) =>
  query('SELECT id FROM "User" WHERE lower(email) = lower($1)', [email])
