import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { log } from '@seontechnologies/playwright-utils/log'
import type { Backend } from '../../fixtures/backend'
import type { Member } from '../../fixtures/member'
import { chooseLocale } from './locale'
import { expectSignedOutHome, openTab } from './navigation'
import type { Phone } from '../os/phone'
import { scrollAboveKeyboard } from './scroll'
import { fillPrivately, type Recurse } from './text'

/** The first read of a new member's notification settings can outlast the usual 15 s. */
const SETTINGS_LOAD_MS = 60_000
/** How long the auth proxy may take to issue a code after the app asks for one. */
const CODE_ISSUE_MS = 30_000

// A test may clear the app and sign the same member in again. Keep the last verified
// sessions for that fixture so each login and the single teardown check catch extra sessions.
const verifiedSessions = new WeakMap<Member, Awaited<ReturnType<Backend['sessions']>>>()

export interface SignInContext {
  screen: Screen
  recurse: Recurse
  backend: Backend
  member: Member
  platform: string
  phone: Phone
  beforeRemoval: (check: () => Promise<void>) => void
}

/**
 * Signs the member in through the real email and code screens, from the signed-out Home. Ends on
 * Profile's tab bar, once the member's own settings have loaded and the backend holds one new
 * session for exactly this member.
 */
export async function signIn({
  screen,
  recurse,
  backend,
  member,
  platform,
  phone,
  beforeRemoval,
}: SignInContext) {
  const id = (name: string) => screen.getByTestId(name)
  const started = Date.now()

  await log.step('Confirm the signed-out Home and the en-US language')
  await expectSignedOutHome(screen)
  await openTab(screen, 'settings')
  await chooseLocale(screen, 'en-US')

  await log.step('Open notification settings and request an emailed sign-in code')
  await id('profile-notifications-row').scrollIntoViewIfNeeded({
    maxSwipes: 5,
    direction: 'down',
  })
  await id('profile-notifications-row').tap()
  await expect(id('notification-settings-screen')).toBeVisible()
  const openSignIn =
    platform === 'ios'
      ? screen.getByText('Sign in', { exact: true })
      : screen.getByType('android.widget.TextView').filter({ hasText: /^Sign in$/ })
  await expect(openSignIn).toHaveCount(1)
  await openSignIn.tap()
  const form = id('signin-screen')
  await expect(form).toBeVisible()

  const submit = id('signin-submit')
  const typing = { screen, recurse, platform, phone }
  await expect(submit).toHaveText('Send sign-in code')
  await expect(submit).toBeDisabled()
  await expect(id('signin-email-input')).toHaveCount(1)
  await fillPrivately(typing, 'signin-email-input', member.email)
  await scrollAboveKeyboard(typing, form, submit, id('signin-email-input'))
  await expect(submit).toBeEnabled()
  const requested = Date.now()
  await submit.tap()
  await expect(id('signin-status')).toHaveText('Check your email for the sign-in code.')
  await expect(submit).toHaveText('Verify code')

  await log.step('Read the code from the local auth proxy and verify it')
  await recurse(
    () => Promise.resolve(backend.signInCode(member.email, requested) !== undefined),
    (issued) => issued,
    {
      timeout: CODE_ISSUE_MS,
      interval: 500,
      log: 'Waiting for the sign-in code',
      error: 'The local auth proxy issued no sign-in code',
    }
  )
  const code = backend.signInCode(member.email, requested)
  if (!code) throw new Error('sign_in_code_missing')
  await expect(id('signin-code-input')).toHaveCount(1)
  await fillPrivately(typing, 'signin-code-input', code)
  await scrollAboveKeyboard(typing, form, submit, id('signin-code-input'))
  await expect(submit).toBeEnabled()
  await submit.tap()

  await expect(id('notification-settings-screen')).toBeVisible()
  // The label and its switch share this name, so the role picks one of the two.
  const controls = screen.getByRole('switch', { name: 'Engagement notifications' })
  const retry = id('notification-settings-retry')
  await expect(controls.or(retry)).toBeVisible({ timeout: SETTINGS_LOAD_MS })
  await expect(retry).not.toBeVisible()
  await expect(controls).toHaveCount(1)
  await expect(controls).toBeVisible()
  await id('app-top-bar-back').tap()
  await expect(id('tab-home')).toBeVisible()

  await log.step('Confirm one new session for exactly this member')
  const sessions = await backend.sessions(member)
  const previous = verifiedSessions.get(member)
  // The backend returns sessions in creation order, starting with signup.
  if (previous) expect(sessions.slice(0, -1)).toEqual(previous)
  else {
    expect(sessions).toHaveLength(2)
    expect(sessions[0]?.id).toBe(member.signupSession)
  }
  expect(sessions.at(-1)?.createdAt).toBeGreaterThanOrEqual(started)
  const requests = backend.authRequests(started)
  expect(requests).toContain('/auth/v1/otp owned-admin-generateLink')
  expect(requests).toContain('/auth/v1/verify real-local-auth')

  verifiedSessions.set(member, sessions)
  if (!previous) {
    beforeRemoval(async () => {
      expect(verifiedSessions.get(member)).toEqual(await backend.sessions(member))
    })
  }
}
