// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC7: the guardian acceptance on the real local stack. The teen's own verified bearer
// creates the invitation; the guardian opens the link, proves the invited address with a real
// Supabase email code read from Mailpit, and only then does Accept grant consent, bound to that
// Auth identity. A visitor who proves another address is refused and nothing is granted.
// GoTrue, Mailpit, the accept page, the API and the isolated database are real. Runs only in the
// owned real-session lane started with GUARDIAN_CONSENT_POLICY=required_13_15.
// GA-01, GA-02.
// Plan: _bmad-output/test-artifacts/test-design/cc81-email-signup-identity-safety-test-design.md
import type { Page } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  createRealCommunityAuthAccount,
  inviteGuardianAsRealTeen,
  readCommunityMailCode,
  realCommunityEmail,
  realSessionSkipReason,
  recordStandInIdentity,
  signupRealCommunityAppUser,
} from '../support/helpers/community-real-session'
import type { ApiRequestFixture } from '../support/helpers/api-test'
import { CONSENT_REQUIRED_TAG } from '../../scripts/e2e-real-session/harness.mjs'

const skipReason = realSessionSkipReason()
test.skip(Boolean(skipReason), skipReason ?? '')
test.use({ authSessionEnabled: false, trace: 'off', video: 'off', screenshot: 'off' })

// A guardian address with no account answers 401 on the profile check after its code verifies,
// and a refused acceptance answers 403: those responses are what these tests assert on, so the
// automatic network error monitor is off for them. Every outcome is asserted on the page and in
// the database instead.
const CONSENT_REQUIRED = {
  annotation: [{ type: 'skipNetworkMonitoring' }],
  tag: CONSENT_REQUIRED_TAG,
}

const WEB = 'http://127.0.0.1:3077'
const REFUSED = 'Sign in with the invited guardian address to accept.'
const prisma = new PrismaClient()
test.afterAll(() => prisma.$disconnect())

/** A birthdate `age` years and half a year ago, so the age holds whatever the date. */
function birthdate(age: number) {
  const now = new Date()
  const birthday = Date.UTC(
    now.getUTCFullYear() - age,
    now.getUTCMonth(),
    now.getUTCDate()
  )
  return new Date(birthday - 182 * 86_400_000).toISOString().slice(0, 10)
}

/** A fresh address, recorded for the run's Auth cleanup before GoTrue creates its user. */
function newPerson(label: string) {
  const email = realCommunityEmail()
  recordStandInIdentity(email, label)
  return email
}

/**
 * A 14-year-old waiting on guardian consent who invites `guardianEmail` with the teen's own
 * verified bearer. Returns the teen and the accept page path from the invitation link.
 */
async function invitedGuardian(
  apiRequest: ApiRequestFixture,
  guardianEmail: string,
  label: string
) {
  const email = realCommunityEmail()
  const appUserId = await signupRealCommunityAppUser(apiRequest, email, birthdate(14))
  const teen = await createRealCommunityAuthAccount({
    email,
    appUserId,
    mapping: 'email',
    label,
  })
  const link = new URL(
    await inviteGuardianAsRealTeen({ ...teen, appUserId }, guardianEmail)
  )
  expect(link.pathname).toBe('/guardian/accept')
  expect(link.searchParams.get('token')).toBeTruthy()
  return {
    teenEmail: email,
    teenId: appUserId,
    acceptPath: `${link.pathname}${link.search}`,
  }
}

// playwright-utils deviation: expect.poll, as email-signup-real-session.spec.ts does, so the
// polled value (the sign-in code) never reaches a recurse log line.
async function readCode(email: string) {
  let code: string | undefined
  await expect
    .poll(async () => (code = await readCommunityMailCode(email)), {
      message: 'the sign-in code reaches Mailpit',
      timeout: 15_000,
    })
    .toBeTruthy()
  return code!
}

/** The accept page's code step: address, send the code, enter it, verify. */
async function proveAddress(page: Page, email: string) {
  const verify = page.getByTestId('guardian-accept-verify')
  await expect(verify).toBeVisible()
  const form = verify.getByTestId('signin-email-code-form')
  await form.locator('input[name="email"]').fill(email)
  await form.locator('button[type="submit"]').click()
  await form.locator('input[name="code"]').waitFor({ state: 'visible' })
  await form.locator('input[name="code"]').fill(await readCode(email))
  await form.locator('button[type="submit"]').click()
  // The page stays on the invitation and shows who is signed in.
  await expect(page.getByTestId('guardian-accept-signed-in')).toHaveText(
    `Signed in as ${email}.`
  )
  await expect(page).toHaveURL(/\/guardian\/accept\?token=/)
}

const accept = (page: Page) =>
  page.getByRole('button', { name: 'Accept invitation' }).click()

/** The Supabase Auth user id the browser session holds, read from the app's own storage. */
async function sessionAuthUserId(page: Page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('couturecast.auth-session')
    return raw ? ((JSON.parse(raw) as { user?: { id?: string } }).user?.id ?? null) : null
  })
}

const invitationOf = (teenId: string) =>
  prisma.guardianInvitation.findMany({
    where: { teen_id: teenId },
    select: { accepted_at: true, accepted_guardian_id: true },
  })

const consentsOf = (teenId: string) =>
  prisma.guardianConsent.findMany({
    where: { teen_id: teenId },
    select: { guardian_id: true, status: true },
  })

const usersWith = (email: string) =>
  prisma.user.findMany({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, auth_user_id: true },
  })

async function teenAccountStatus(teenId: string) {
  const profile = await prisma.userProfile.findUnique({ where: { user_id: teenId } })
  return (profile?.preferences as { compliance?: { accountStatus?: string } } | null)
    ?.compliance?.accountStatus
}

test(
  'GA-01: the invited guardian proves the address with a code, accepts, and consent is granted to that identity',
  CONSENT_REQUIRED,
  async ({ page, apiRequest }) => {
    const guardianEmail = newPerson('guardian-accept-guardian')
    const { teenEmail, teenId, acceptPath } = await invitedGuardian(
      apiRequest,
      guardianEmail,
      'guardian-accept-teen'
    )

    await page.goto(acceptPath)
    // Without a session the page asks for the code first; there is nothing to accept yet.
    await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)
    await proveAddress(page, guardianEmail)
    const guardianAuthUserId = await sessionAuthUserId(page)
    expect(guardianAuthUserId).not.toBeNull()
    // Proving the address alone grants nothing.
    expect(await consentsOf(teenId)).toEqual([])

    // Story 8.1 AC7 ("or an existing session for it"): reopening the link with the verified
    // session keeps the guardian on the invitation, signed in, with Accept offered.
    await page.reload()
    await expect(page).toHaveURL(`${WEB}${acceptPath}`)
    await expect(page.getByTestId('guardian-accept-signed-in')).toHaveText(
      `Signed in as ${guardianEmail}.`
    )

    await accept(page)
    await expect(page.getByTestId('guardian-accept-success')).toHaveText(
      `Consent recorded for ${teenEmail}. Guardian account ${guardianEmail} is now linked.`
    )
    await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)

    // The guardian row exists once, bound to the identity that proved the address.
    const [guardian, ...extra] = await usersWith(guardianEmail)
    expect(extra).toEqual([])
    expect(guardian!.auth_user_id).toBe(guardianAuthUserId)
    expect(await consentsOf(teenId)).toEqual([
      { guardian_id: guardian!.id, status: 'granted' },
    ])
    const [invitation] = await invitationOf(teenId)
    expect(invitation!.accepted_guardian_id).toBe(guardian!.id)
    expect(invitation!.accepted_at).not.toBeNull()
    expect(await teenAccountStatus(teenId)).toBe('active')
  }
)

test(
  'GA-02: a visitor who proves a different address is refused and nothing is granted',
  CONSENT_REQUIRED,
  async ({ page, apiRequest }) => {
    const guardianEmail = newPerson('guardian-accept-invited')
    const visitorEmail = newPerson('guardian-accept-visitor')
    const { teenEmail, teenId, acceptPath } = await invitedGuardian(
      apiRequest,
      guardianEmail,
      'guardian-accept-refused-teen'
    )

    await page.goto(acceptPath)
    await proveAddress(page, visitorEmail)
    await accept(page)
    await expect(page.getByTestId('guardian-accept-error')).toHaveText(REFUSED)
    await expect(page.getByTestId('guardian-accept-success')).toHaveCount(0)

    // Nothing was granted or bound: the invitation is pending, no consent, no visitor row.
    expect(await invitationOf(teenId)).toEqual([
      { accepted_at: null, accepted_guardian_id: null },
    ])
    expect(await consentsOf(teenId)).toEqual([])
    expect(await usersWith(visitorEmail)).toEqual([])
    expect(await usersWith(guardianEmail)).toEqual([])
    expect(await teenAccountStatus(teenId)).toBe('pending_guardian_consent')

    // The visitor can step aside and the invited guardian proves the address on the same page.
    await page.getByRole('button', { name: 'Use a different address' }).click()
    await expect(page.getByTestId('guardian-accept-error')).toHaveCount(0)
    await expect(page.getByTestId('guardian-accept-signed-in')).toHaveCount(0)
    await proveAddress(page, guardianEmail)
    await accept(page)
    await expect(page.getByTestId('guardian-accept-success')).toHaveText(
      `Consent recorded for ${teenEmail}. Guardian account ${guardianEmail} is now linked.`
    )
    const [guardian] = await usersWith(guardianEmail)
    expect(await consentsOf(teenId)).toEqual([
      { guardian_id: guardian!.id, status: 'granted' },
    ])
    expect(await usersWith(visitorEmail)).toEqual([])
  }
)
