// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 AC17: the web journey on the real local stack. A member signs up with a real emailed
// code, signs in on a second device, deletes the account from Account, and signs up again with the
// same address. Supabase Auth, Mailpit, the API and the isolated database are real.
// Runs only in the owned real-session lane. 8.17-E2E-01 and 8.17-E2E-02.
import type { Browser, Locator, Page } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { checkA11y } from '../support/helpers/accessibility'
import {
  discardCommunityMail,
  localAuthUsersByEmail,
  readCommunityMailCode,
  realCommunityEmail,
  realSessionSkipReason,
  recordSignupIdentity,
} from '../support/helpers/community-real-session'

const skipReason = realSessionSkipReason()
test.skip(Boolean(skipReason), skipReason ?? '')
test.use({ authSessionEnabled: false, trace: 'off', video: 'off', screenshot: 'off' })

// The deleted identity answering 401 is what these tests assert on, so the automatic network
// error monitor is off; every outcome is asserted on the page, the API and both databases.
const EXPECTED_AUTH_ERRORS = { annotation: [{ type: 'skipNetworkMonitoring' }] }

const WEB = 'http://127.0.0.1:3077'
const API = 'http://127.0.0.1:4077'
const prisma = new PrismaClient()
test.afterAll(() => prisma.$disconnect())

const accountId = async (email: string) =>
  (await prisma.user.findUniqueOrThrow({ where: { email } })).id

async function readCode(email: string) {
  let code: string | undefined
  await expect
    .poll(async () => (code = await readCommunityMailCode(email)), {
      message: 'the code reaches Mailpit',
      timeout: 15_000,
    })
    .toBeTruthy()
  return code!
}

/**
 * Runs `send` until a fresh code arrives. GoTrue spaces mails to one address by max_frequency
 * (1 s locally), so a request that comes too soon sends nothing and is made again.
 */
async function freshCode(email: string, send: () => Promise<void>) {
  await discardCommunityMail(email)
  await expect(async () => {
    await send()
    await expect.poll(() => readCommunityMailCode(email), { timeout: 2_000 }).toBeTruthy()
  }).toPass({ timeout: 20_000 })
  return readCode(email)
}

async function submitEmailCode(page: Page, door: 'signin' | 'signup', email: string) {
  const form = page.getByTestId(`${door}-email-code-form`)
  await form.locator('input[name="email"]').fill(email)
  const code = await freshCode(email, async () => {
    if (await form.locator('input[name="code"]').isVisible()) return
    await form.locator('button[type="submit"]').click()
  })
  await form.locator('input[name="code"]').fill(code)
  await form.locator('button[type="submit"]').click()
}

async function signUp(page: Page, email: string) {
  await page.goto('/signup')
  await submitEmailCode(page, 'signup', email)
  await page.getByLabel('Birthdate').fill('1990-06-15')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(`${WEB}/`)
  return accountId(email)
}

async function signedInDevice(browser: Browser, email: string) {
  const page = await (await browser.newContext({ baseURL: WEB })).newPage()
  await page.goto('/signin')
  await submitEmailCode(page, 'signin', email)
  await expect(page).toHaveURL(`${WEB}/`)
  const token = await page.evaluate(() => {
    const raw = window.localStorage.getItem('couturecast.auth-session')
    return (JSON.parse(raw!) as { access_token: string }).access_token
  })
  return { page, token }
}

/**
 * AC16: a step as a member meets it, in both schemes: no axe violation (contrast and names), every
 * control at least 44 px high, and `focused` holding the focus, where the step moves it.
 */
async function expectAccessibleStep(page: Page, focused?: Locator) {
  if (focused) await expect(focused).toBeFocused()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await checkA11y(page)
  }
  await page.emulateMedia({ colorScheme: null })
  const controls = page.locator('main').locator('a, button, input:not([type="checkbox"])')
  for (const control of await controls.all())
    expect(
      (await control.boundingBox())?.height,
      await control.evaluate((element) => element.outerHTML)
    ).toBeGreaterThanOrEqual(44)
}

/** Opens the code step from Account and returns the code that was mailed. */
async function openCodeStep(page: Page, email: string) {
  return freshCode(email, async () => {
    const next = page.getByTestId('account-deletion-continue')
    if (await next.isVisible()) await next.click()
  })
}

test(
  '8.17-E2E-01: a member deletes the account, every device is signed out and the address starts again',
  EXPECTED_AUTH_ERRORS,
  async ({ page, browser }) => {
    const email = realCommunityEmail()
    recordSignupIdentity(email, 'account-deletion')
    const deletedId = await signUp(page, email)
    const second = await signedInDevice(browser, email)
    const profile = () =>
      second.page.request.get(`${API}/api/v1/user/profile`, {
        headers: { authorization: `Bearer ${second.token}` },
      })
    expect((await profile()).status()).toBe(200)

    await page.goto('/settings/account')
    await page.getByTestId('account-delete-row').click()
    await expect(page.getByTestId('account-deletion-continue')).toBeVisible()
    await expectAccessibleStep(page)
    const code = await openCodeStep(page, email)

    // A wrong code leaves the account and the session as they were.
    const form = page.getByTestId('account-deletion-code-form')
    const field = form.locator('[name="code"]')
    await expect(form.getByRole('status')).toContainText(email)
    await expectAccessibleStep(page, field)
    await field.fill(code === '000000' ? '111111' : '000000')
    await page.getByTestId('account-deletion-confirm').click()
    await expect(page.getByTestId('account-deletion-error')).toContainText(
      'Nothing was deleted'
    )
    await expect(form.getByRole('alert')).toBeVisible()
    await expect(field).toHaveAccessibleDescription(/Nothing was deleted/)
    await expectAccessibleStep(page, field)
    expect(await accountId(email)).toBe(deletedId)
    expect((await profile()).status()).toBe(200)

    // The second device has a screen of the account open meanwhile.
    await second.page.goto('/settings/account')
    await expect(second.page.getByTestId('account-delete-row')).toBeVisible()
    await second.page.evaluate(() => Object.assign(window, { sameDocument: true }))

    await field.fill(code)
    await page.getByTestId('account-deletion-confirm').click()
    const receipt = page.getByTestId('account-deletion-receipt')
    await expect(receipt).toBeVisible()
    await expectAccessibleStep(page, receipt.locator('p').first())

    // The identity and every personal detail are gone from both databases at once.
    expect(await localAuthUsersByEmail(email)).toEqual([])
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull()
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: deletedId },
        select: { auth_user_id: true, profile: true },
      })
    ).toMatchObject({ auth_user_id: null })
    const request = await prisma.accountDeletionRequest.findFirstOrThrow({
      where: { user_id: deletedId },
    })
    const status = page.getByTestId('account-deletion-status-link')
    await expect(status).toHaveAttribute(
      'href',
      `${WEB}/account-deletion/status#${request.reference}`
    )
    // This browser keeps nothing of the account.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(
            (key) =>
              key.startsWith('couturecast.') && key !== 'couturecast.display-preferences'
          )
        )
      )
      .toEqual([])

    // The second device's next ordinary call is refused, and the screen that made it shows the
    // signed-out app without a reload.
    await second.page.getByTestId('account-delete-row').click()
    await expect(second.page.getByTestId('account-deletion-sign-in')).toBeVisible()
    expect(await second.page.evaluate(() => 'sameDocument' in window)).toBe(true)
    expect((await profile()).status()).toBe(401)
    await second.page.context().close()

    await status.click()
    await expect(page.getByTestId('account-deletion-status')).toContainText('In progress')
    await expect(page.locator('main')).not.toContainText(email)
    await expectAccessibleStep(page)

    const nextId = await signUp(page, email)
    expect(nextId).not.toBe(deletedId)
    expect(
      await prisma.accountDeletionRequest.count({ where: { user_id: nextId } })
    ).toBe(0)
  }
)

test(
  '8.17-E2E-02: the public page leads to the deletion screen, and a reload keeps the receipt of a lost answer',
  EXPECTED_AUTH_ERRORS,
  async ({ page, interceptNetworkCall }) => {
    const email = realCommunityEmail()
    recordSignupIdentity(email, 'account-deletion-public')
    const id = await signUp(page, email)

    // Signed out and back in: the rest runs in one browser, as a visitor of the public page does.
    const visitor = page
    await visitor.context().clearCookies()
    await visitor.evaluate(() => {
      localStorage.clear()
      sessionStorage.clear()
    })
    await visitor.goto('/account-deletion')
    const start = visitor.getByTestId('public-account-deletion-start')
    await expect(start).toHaveAttribute('href', '/signin?next=account-deletion')
    await start.click()
    await submitEmailCode(visitor, 'signin', email)
    await expect(visitor).toHaveURL(`${WEB}/settings/account/delete`)
    await expect(visitor.getByTestId('account-deletion-continue')).toBeVisible()

    // Cancel changes nothing.
    await visitor.getByRole('link', { name: 'Cancel' }).click()
    await expect(visitor).toHaveURL(`${WEB}/settings/account`)
    await expect(visitor.getByTestId('account-delete-row')).toBeVisible()
    expect(await accountId(email)).toBe(id)
    expect(await prisma.accountDeletionRequest.count({ where: { user_id: id } })).toBe(0)

    // The server accepts the request, and its answer never reaches the page.
    await visitor.getByTestId('account-delete-row').click()
    const code = await openCodeStep(visitor, email)
    let accepted = () => undefined as void
    const reachedServer = new Promise<void>((resolve) => (accepted = resolve))
    const lost = interceptNetworkCall({
      method: 'POST',
      url: '**/api/v1/account/deletion',
      handler: async (route) => {
        await route.fetch()
        accepted()
      },
    })
    await visitor.getByLabel('6-digit code').fill(code)
    await visitor.getByTestId('account-deletion-confirm').click()
    await reachedServer
    void lost.catch(() => undefined)
    const { reference } = await prisma.accountDeletionRequest.findFirstOrThrow({
      where: { user_id: id },
    })
    await visitor.reload()
    await expect(visitor.getByTestId('account-deletion-status-link')).toHaveAttribute(
      'href',
      `${WEB}/account-deletion/status#${reference}`
    )
    expect(
      await visitor.evaluate(() => localStorage.getItem('couturecast.auth-session'))
    ).toBeNull()
  }
)
