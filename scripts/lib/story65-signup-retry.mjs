// Learning path Step 118: GitHub Actions cache budget (CC-8.15 native dispatch triage).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// ios-native 46929113975 (ios-story65, job 143632412353) failed in prepare with "Owned app signup
// failed: 503". The owned GoTrue log shows why: `PUT /user` answered 500 after 5.87 s, "couldn't
// start a new transaction ... context canceled". The API's first binding retires any
// pre-registered password through that call (Story 8.1 AC8, apps/api/src/modules/auth/
// supabase-auth-admin.ts) and gives up after ADMIN_TIMEOUT_MS (5 s); the macOS runner was loaded
// (host sample load1 111, 155 MB free), and the API answers 503 by design. The binding commits
// only after the password change, so the harness retries the finish once after a pause and
// records that it did; the product's timeout is unchanged.

/** The pause before the one retry of a signup finish that answered 503. */
export const SIGNUP_RETRY_PAUSE_MS = 3_000

const pauseFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs `request` (the federated signup finish) and, when it answers 503, once more after
 * SIGNUP_RETRY_PAUSE_MS. A retry is reported to `record` with closed values only: the account
 * label and the statuses seen. Any other status is returned as it came.
 *
 * @template {{ status: number }} T
 * @param {{
 *   request: () => Promise<T>,
 *   label: string,
 *   pause?: (ms: number) => Promise<unknown>,
 *   record?: (retry: { label: string, statuses: number[], pauseMs: number }) => void,
 * }} options
 * @returns {Promise<T>}
 */
export async function finishSignupWithRetry({
  request,
  label,
  pause = pauseFor,
  record = () => undefined,
}) {
  const first = await request()
  if (first.status !== 503) return first
  await pause(SIGNUP_RETRY_PAUSE_MS)
  const second = await request()
  record({
    label,
    statuses: [first.status, second.status],
    pauseMs: SIGNUP_RETRY_PAUSE_MS,
  })
  return second
}
