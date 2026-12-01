// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Story 8.1 AC4 and AC6: the web email signup on the real local stack. The address is proven with a
// real Supabase email code read from Mailpit, and only then does the finish step store the
// birthdate through the verified-identity route, in the order the Google signup already uses.
// GoTrue, Mailpit, the app's signup and finish pages, the API and the isolated database are real.
// Runs only in the owned real-session lane.
// 8.1-E2E-01 to 8.1-E2E-04.
// Plan: _bmad-output/test-artifacts/test-design/cc81-email-signup-identity-safety-test-design.md
import type { Page, Request } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  localAuthUsersByEmail,
  readCommunityMailCode,
  realCommunityEmail,
  realSessionSkipReason,
  recordStandInIdentity,
} from '../support/helpers/community-real-session'
import { CONSENT_REQUIRED_TAG } from '../../scripts/e2e-real-session/harness.mjs'

const skipReason = realSessionSkipReason()
test.skip(Boolean(skipReason), skipReason ?? '')
test.use({ authSessionEnabled: false, trace: 'off', video: 'off', screenshot: 'off' })

// A verified identity without an account answers 401 on the profile check and a refused finish
// answers 403: those responses are what these tests assert on, so the automatic network error
// monitor is off for them. Every outcome is asserted on the page and in both databases instead.
const EXPECTED_AUTH_ERRORS = { annotation: [{ type: 'skipNetworkMonitoring' }] }
const CONSENT_REQUIRED = { ...EXPECTED_AUTH_ERRORS, tag: CONSENT_REQUIRED_TAG }

const WEB = 'http://127.0.0.1:3077'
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

const accounts = (email: string) =>
  prisma.user.findMany({
    where: { email: { equals: email, mode: 'insensitive' } },
    include: { profile: true, comfort_profile: true },
  })

/** The Supabase Auth user id the browser session holds, read from the app's own storage. */
async function sessionAuthUserId(page: Page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('couturecast.auth-session')
    return raw ? ((JSON.parse(raw) as { user?: { id?: string } }).user?.id ?? null) : null
  })
}

type Milestone = { at: number; kind: 'verify' | 'signup'; method: string; path: string }

/**
 * Records, in order, the email code verification against Auth and every request to the API's
 * signup routes. The ordering assertion (AC4) reads this list.
 */
function recordSignupOrder(page: Page) {
  const milestones: Milestone[] = []
  let sequence = 0
  page.on('request', (request: Request) => {
    const url = new URL(request.url())
    if (url.pathname === '/auth/v1/verify' && request.method() === 'POST')
      milestones.push({
        at: sequence++,
        kind: 'verify',
        method: 'POST',
        path: url.pathname,
      })
    else if (url.pathname.startsWith('/api/v1/auth/signup'))
      milestones.push({
        at: sequence++,
        kind: 'signup',
        method: request.method(),
        path: url.pathname,
      })
  })
  return milestones
}

/** A fresh address, recorded for the run's Auth cleanup before GoTrue creates its user. */
function newPerson(label: string) {
  const email = realCommunityEmail()
  recordStandInIdentity(email, label)
  return email
}

async function readCode(email: string) {
  let code: string | undefined
  await expect
    .poll(async () => (code = await readCommunityMailCode(email)), {
      message: 'the signup code reaches Mailpit',
      timeout: 15_000,
    })
    .toBeTruthy()
  return code!
}

/** The signup screen: address, send the code, enter it, verify. Lands on the finish step. */
async function proveAddress(page: Page, email: string) {
  await page.goto('/signup')
  // AC4: the signup screen no longer asks for a birthdate or a guardian.
  await expect(page.getByLabel('Birthdate')).toHaveCount(0)
  await expect(page.getByLabel('Guardian email')).toHaveCount(0)
  const form = page.getByTestId('signup-email-code-form')
  await form.locator('input[name="email"]').fill(email)
  await form.locator('button[type="submit"]').click()
  await form.locator('input[name="code"]').waitFor({ state: 'visible' })
  await form.locator('input[name="code"]').fill(await readCode(email))
  await form.locator('button[type="submit"]').click()
  await expect(page).toHaveURL(`${WEB}/signup/finish?door=signup`)
  await expect(page.getByTestId('finish-signup-email')).toHaveText(email)
}

async function finish(page: Page, age: number) {
  await page.getByLabel('Birthdate').fill(birthdate(age))
  await page.getByRole('button', { name: 'Create account' }).click()
}

test(
  '8.1-E2E-01: an adult proves the address first, then the birthdate creates one bound account',
  EXPECTED_AUTH_ERRORS,
  async ({ page }) => {
    const email = newPerson('email-signup-adult')
    const order = recordSignupOrder(page)

    await proveAddress(page, email)
    // Nothing is stored until the birthdate is sent with the verified identity.
    expect(await accounts(email)).toEqual([])
    const authUserId = await sessionAuthUserId(page)
    expect(authUserId).not.toBeNull()

    await finish(page, 30)
    await expect(page).toHaveURL(`${WEB}/`)

    const [account, ...extra] = await accounts(email)
    expect(extra).toEqual([])
    expect(account!.auth_user_id).toBe(authUserId)
    expect(account!.profile!.preferences).toEqual({
      compliance: { accountStatus: 'active', guardianConsentRequired: false },
    })
    expect(account!.comfort_profile).not.toBeNull()

    // AC4: verification precedes every signup request, the removed route is never called, and
    // the only write is the verified-identity finish.
    const firstVerify = order.find((milestone) => milestone.kind === 'verify')
    expect(firstVerify).toBeDefined()
    const signupCalls = order.filter((milestone) => milestone.kind === 'signup')
    expect(signupCalls.every((call) => call.at > firstVerify!.at)).toBe(true)
    expect(signupCalls.map((call) => call.path)).not.toContain('/api/v1/auth/signup')
    expect(
      signupCalls.filter((call) => call.method === 'POST').map((call) => call.path)
    ).toEqual(['/api/v1/auth/signup/federated'])

    const authUsers = await localAuthUsersByEmail(email)
    expect(authUsers).toEqual([{ id: authUserId, providers: ['email'] }])
  }
)

test(
  '8.1-E2E-02: a 14-year-old is pending guardian consent and sees the invite step',
  CONSENT_REQUIRED,
  async ({ page }) => {
    const email = newPerson('email-signup-teen')
    await proveAddress(page, email)
    await finish(page, 14)

    await expect(page.getByTestId('finish-signup-outcome')).toBeVisible()
    await expect(page.getByLabel('Guardian email')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send guardian invite' })).toBeVisible()
    const [account, ...extra] = await accounts(email)
    expect(extra).toEqual([])
    expect(account!.profile!.preferences).toEqual({
      compliance: {
        accountStatus: 'pending_guardian_consent',
        guardianConsentRequired: true,
      },
    })
  }
)

test(
  '8.1-E2E-03: a child is refused, the Supabase identity is deleted and nothing is stored',
  EXPECTED_AUTH_ERRORS,
  async ({ page }) => {
    const email = newPerson('email-signup-under13')
    await proveAddress(page, email)
    expect(await localAuthUsersByEmail(email)).toHaveLength(1)

    await finish(page, 12)
    await expect(page.getByTestId('finish-signup-outcome')).toBeVisible()
    expect(await accounts(email)).toEqual([])
    expect(await localAuthUsersByEmail(email)).toEqual([])
    expect(await sessionAuthUserId(page)).toBeNull()
  }
)

test(
  '8.1-E2E-04: a verified person who reloads before the birthdate resumes at the finish step',
  EXPECTED_AUTH_ERRORS,
  async ({ page }) => {
    const email = newPerson('email-signup-resume')
    await proveAddress(page, email)
    await page.reload()
    await expect(page).toHaveURL(`${WEB}/signup/finish?door=signup`)
    await expect(page.getByTestId('finish-signup-email')).toHaveText(email)
    expect(await accounts(email)).toEqual([])

    await finish(page, 30)
    await expect(page).toHaveURL(`${WEB}/`)
    expect(await accounts(email)).toHaveLength(1)
  }
)
