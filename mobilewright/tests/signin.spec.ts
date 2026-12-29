// Learning path Step 130: Native tests with Mobilewright.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-130-native-tests-with-mobilewright
import type { Device, Screen } from '@mobilewright/core'
import {
  expect,
  log,
  test,
  type GarmentMaterial,
  type MobileRuntime,
} from '../support/merged-fixtures'
import {
  MATERIAL_LABELS,
  MAX_SETTINGS_SWIPES,
  MAX_WARDROBE_SWIPES,
  OTP_POLL_INTERVAL_MS,
  OTP_POLL_TIMEOUT_MS,
  PREFERENCES_LOAD_TIMEOUT_MS,
  RELAUNCH_READY_TIMEOUT_MS,
  type RecurseFixtureFn,
  fillMaskedField,
  relaunchStandaloneApp,
  selectGarmentMaterial,
} from '../support/helpers/native-actions'

async function verifySignedOutLogin(
  screen: Screen,
  recurse: RecurseFixtureFn,
  mobileRuntime: MobileRuntime
) {
  const id = (name: string) => screen.getByTestId(name)

  await log.step('Confirm signed-out home state and en-US locale')
  await expect(id('home-signed-out-welcome')).toBeVisible()
  await expect(id('tab-home')).toBeVisible()
  mobileRuntime.mark('signed-out')

  await id('tab-settings').tap()
  await expect(id('settings-screen')).toBeVisible()
  await id('profile-language-row').scrollIntoViewIfNeeded({
    maxSwipes: MAX_SETTINGS_SWIPES,
  })
  await id('profile-language-row').tap()
  await expect(id('settings-language-screen')).toBeVisible()
  const enUs = id('locale-btn-en-US')
  if (await enUs.isEnabled()) await enUs.tap()
  await expect(enUs).toBeDisabled()
  await expect(id('locale-btn-fr-FR')).toBeEnabled()
  await expect(enUs).toBeDisabled()
  await id('app-top-bar-back').tap()
  await expect(id('settings-screen')).toBeVisible()
  mobileRuntime.mark('locale')

  await log.step('Open notification settings and request a real email sign-in code')
  await id('profile-notifications-row').scrollIntoViewIfNeeded({
    maxSwipes: MAX_SETTINGS_SWIPES,
    direction: 'down',
  })
  await id('profile-notifications-row').tap()
  await expect(id('notification-settings-screen')).toBeVisible()
  const signIn =
    mobileRuntime.platform === 'ios'
      ? screen.getByText('Sign in', { exact: true })
      : screen.getByType('android.widget.TextView').filter({ hasText: /^Sign in$/ })
  await expect(signIn).toHaveCount(1)
  await signIn.tap()
  await expect(id('signin-screen')).toBeVisible()

  const submit = id('signin-submit')
  await expect(submit).toHaveText('Send sign-in code')
  await expect(submit).toBeDisabled()
  mobileRuntime.mark('sign-in-form')

  await expect(id('signin-email-input')).toHaveCount(1)
  await fillMaskedField({
    screen,
    recurse,
    mobileRuntime,
    testId: 'signin-email-input',
    value: mobileRuntime.email,
  })
  await expect(submit).toBeEnabled()

  const issuedSince = Date.now()
  await submit.tap()
  await expect(id('signin-status')).toHaveText('Check your email for the sign-in code.')
  await expect(submit).toHaveText('Verify code')
  mobileRuntime.mark('code-sent')

  await log.step('Poll local auth proxy for fresh OTP and complete verification')
  await recurse(
    () => Promise.resolve(Boolean(mobileRuntime.readFreshOtp(issuedSince))),
    (ready) => ready === true,
    {
      timeout: OTP_POLL_TIMEOUT_MS,
      interval: OTP_POLL_INTERVAL_MS,
      log: 'Waiting for fresh local sign-in code',
      error: 'Local auth proxy did not issue a fresh sign-in code in time',
    }
  )
  const code = mobileRuntime.readFreshOtp(issuedSince)
  if (!code) throw new Error('Missing fresh local code after poll succeeded')

  await expect(id('signin-code-input')).toHaveCount(1)
  await fillMaskedField({
    screen,
    recurse,
    mobileRuntime,
    testId: 'signin-code-input',
    value: code,
  })
  await expect(submit).toBeEnabled()
  await submit.tap()

  await expect(id('notification-settings-screen')).toBeVisible()
  const controls = screen.getByText('Engagement notifications', { exact: true })
  const retry = id('notification-settings-retry')
  await expect(controls.or(retry)).toBeVisible({ timeout: PREFERENCES_LOAD_TIMEOUT_MS })
  await expect(retry).not.toBeVisible()
  await expect(controls).toBeVisible()
  mobileRuntime.mark('member-controls')

  await id('app-top-bar-back').tap()
  await expect(id('tab-home')).toBeVisible()
  mobileRuntime.mark('tabs')
}

async function openShoesAndAssertDetail(
  screen: Screen,
  shoesId: string,
  expectedMaterial: GarmentMaterial
) {
  const id = (name: string) => screen.getByTestId(name)
  await id('tab-wardrobe').tap()
  await expect(id('wardrobe-screen')).toBeVisible()
  const card = id(`garment-open-${shoesId}`)
  await card.scrollIntoViewIfNeeded({ maxSwipes: MAX_WARDROBE_SWIPES })
  await expect(card).toHaveCount(1)
  await expect(card).toHaveText(/\bshoes\b/i)
  await card.tap()
  await expect(id('garment-detail')).toBeVisible()
  await expect(id('app-top-bar-back')).toBeVisible()
  await expect(id('garment-detail-photo')).toBeVisible()
  await expect(id('garment-detail-category')).toHaveText('Shoes')
  await expect(id('garment-detail-material')).toHaveText(
    MATERIAL_LABELS[expectedMaterial]
  )
  await expect(id('style-piece-open')).toBeVisible()
}

async function relaunchToAuthenticatedHome(
  screen: Screen,
  device: Device,
  bundleId: string
) {
  const id = (name: string) => screen.getByTestId(name)
  await relaunchStandaloneApp(device, bundleId)
  await expect(id('tab-home')).toBeVisible({ timeout: RELAUNCH_READY_TIMEOUT_MS })
  await expect(id('outfit-recommendation-card')).toBeVisible({
    timeout: RELAUNCH_READY_TIMEOUT_MS,
  })
  await expect(id('home-signed-out-welcome')).not.toBeVisible()
}

test.describe('Standalone mobile member journeys', () => {
  test('[P0] @signin MW-SIGNIN | signed-out member verifies an email code', async ({
    screen,
    device,
    apiRequest,
    recurse,
    mobileRuntime,
  }) => {
    expect(device.id).toBe(mobileRuntime.deviceId)

    await log.step('Verify isolated local API health via playwright-utils apiRequest')
    const health = await apiRequest({
      method: 'GET',
      path: '/api/health',
      baseUrl: mobileRuntime.apiBaseUrl,
    })
    expect(health.status).toBe(200)

    await verifySignedOutLogin(screen, recurse, mobileRuntime)
  })

  test('[P0] @member MW-MEMBER | signed-in member verifies profile navigation and durable wardrobe tag edit', async ({
    screen,
    device,
    apiRequest,
    recurse,
    mobileRuntime,
  }) => {
    expect(device.id).toBe(mobileRuntime.deviceId)
    const shoesId = mobileRuntime.shoesId
    if (!shoesId) throw new Error('Missing seeded MW_SHOES_ID for @member journey')

    await log.step('Verify isolated local API health and initial Cotton fixture')
    const health = await apiRequest({
      method: 'GET',
      path: '/api/health',
      baseUrl: mobileRuntime.apiBaseUrl,
    })
    expect(health.status).toBe(200)
    await mobileRuntime.assertShoesMaterial('cotton')

    await verifySignedOutLogin(screen, recurse, mobileRuntime)

    const id = (name: string) => screen.getByTestId(name)

    await log.step('0.13 sanity: relaunch authenticated app and verify Profile screen')
    await relaunchToAuthenticatedHome(screen, device, mobileRuntime.bundleId)
    mobileRuntime.mark('member-home')
    await id('tab-settings').tap()
    await expect(id('settings-screen')).toBeVisible()
    await id('profile-account-row').scrollIntoViewIfNeeded({
      direction: 'down',
      maxSwipes: MAX_SETTINGS_SWIPES,
    })
    await expect(id('profile-account-row')).toBeVisible()
    await expect(id('app-top-bar-title')).toHaveText('Profile')
    const navShot = await screen.screenshot({ format: 'png' })
    expect(navShot.length).toBeGreaterThan(0)
    mobileRuntime.saveEvidenceScreenshot('tab-navigation', navShot)
    mobileRuntime.mark('profile')

    await log.step(
      '7.5-MAE-001: edit seeded shoes from Cotton to Wool and confirm persistence'
    )
    await openShoesAndAssertDetail(screen, shoesId, 'cotton')
    mobileRuntime.mark('shoes-cotton')
    await selectGarmentMaterial(screen, 'wool')
    await expect(id('garment-detail-material')).toHaveText('Wool')
    const savedShot = await screen.screenshot({ format: 'png' })
    expect(savedShot.length).toBeGreaterThan(0)
    mobileRuntime.saveEvidenceScreenshot('garment-detail-tag-edit-saved', savedShot)
    await mobileRuntime.assertShoesMaterial('wool')
    mobileRuntime.mark('saved-wool')

    await log.step('7.5-MAE-001: relaunch to verify durable Wool, then restore Cotton')
    await relaunchToAuthenticatedHome(screen, device, mobileRuntime.bundleId)
    await openShoesAndAssertDetail(screen, shoesId, 'wool')
    mobileRuntime.mark('durable-wool')
    await selectGarmentMaterial(screen, 'cotton')
    await expect(id('garment-detail-material')).toHaveText('Cotton')
    await id('app-top-bar-back').tap()
    await expect(id('wardrobe-screen')).toBeVisible()
    const flowShot = await screen.screenshot({ format: 'png' })
    expect(flowShot.length).toBeGreaterThan(0)
    mobileRuntime.saveEvidenceScreenshot('garment-detail-tag-edit-flow', flowShot)
    await mobileRuntime.assertShoesMaterial('cotton')
    mobileRuntime.mark('restored-cotton')
  })
})
