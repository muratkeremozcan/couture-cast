// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { setTimeout as delay } from 'node:timers/promises'
import { expect } from '@mobilewright/core'
import {
  DEFAULT_RECEIVER_LABEL,
  cancelAndroidShareSheet,
  chooseAndroidShareReceiver,
} from '../support/os/share-sheet.mjs'
import { readPreviewDigestFromTree } from './evidence.mjs'

export const DEFAULT_SHARE_COPY = Object.freeze({
  saved: 'Saved to photos',
  saving: 'Saving',
  shareClosed: 'Share closed. Your card is still here.',
  shared: 'Shared',
  sentToApp: 'Sent to the app you chose.',
})

async function pollCondition(poll, command, predicate, options) {
  if (poll) return poll(command, predicate, options)
  const deadline = Date.now() + options.timeout
  for (;;) {
    const value = await command()
    if (predicate(value)) return value
    if (Date.now() >= deadline) throw new Error(options.error)
    await delay(options.interval ?? 250)
  }
}

async function dismissDevMenu(screen) {
  const openPrompt = screen.getByText(/Open in /)
  if (await openPrompt.isVisible()) {
    const open = screen.getByText('Open', { exact: true })
    if (await open.isVisible()) await open.tap()
    return true
  }
  const onboarding = screen.getByText(/This is the developer menu/)
  if (await onboarding.isVisible()) {
    const cont = screen.getByText('Continue', { exact: true })
    if (await cont.isVisible()) await cont.tap()
    return true
  }
  const menu = screen.getByText(/Connected to:|Performance monitor/)
  if (await menu.isVisible()) {
    const close = screen.getByText('Close', { exact: true })
    if (await close.isVisible()) await close.tap()
    return true
  }
  return false
}

async function returnToTabs(screen) {
  for (const id of ['app-top-bar-back', 'comments-close']) {
    const button = screen.getByTestId(id)
    if (await button.isVisible()) {
      await button.tap()
      return true
    }
  }
  const up = screen.getByLabel('Navigate up', { exact: true })
  if (await up.isVisible()) {
    await up.tap()
    return true
  }
  return false
}

/**
 * Replaces `maestro/story65/open-app.yaml`. Absorbs the Expo development menu on first load,
 * pops any pushed stack screen, and waits until `tab-home` is visible.
 */
export async function openApp(session, { timeout = 45_000, poll } = {}) {
  const { screen } = session
  const homeTab = screen.getByTestId('tab-home')
  await pollCondition(
    poll,
    async () => {
      if (await homeTab.isVisible()) return true
      if (await dismissDevMenu(screen)) return false
      if (await returnToTabs(screen)) return false
      return homeTab.isVisible()
    },
    (ready) => ready === true,
    {
      timeout,
      interval: 350,
      log: 'Waiting for tab-home after app launch',
      error: 'open_app_tab_home_not_visible',
    }
  )
  await expect(homeTab).toBeVisible({ timeout: 15_000 })
}

/** Replaces `maestro/story65/set-locale.yaml`. Selects `locale` in Profile and returns. */
export async function setLocale(session, { locale = 'en-US' } = {}) {
  const { screen } = session
  const id = (name) => screen.getByTestId(name)
  await id('tab-settings').tap()
  await expect(id('settings-screen')).toBeVisible()
  await id('profile-language-row').scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await id('profile-language-row').tap()
  await expect(id('settings-language-screen')).toBeVisible()

  const chosen = id(`locale-btn-${locale}`)
  if (await chosen.isEnabled()) await chosen.tap()
  await expect(chosen).toBeDisabled()
  await expect(id(`locale-btn-${locale === 'fr-FR' ? 'en-US' : 'fr-FR'}`)).toBeEnabled()

  await id('app-top-bar-back').tap()
  await expect(id('settings-screen')).toBeVisible()
}

const fieldValue = (locator, platform) =>
  platform === 'ios' ? locator.getValue() : locator.getText()

async function fillPrivately(session, testId, value, poll) {
  const { screen, platform = 'android' } = session
  const input = screen.getByTestId(testId)
  await input.fill(value, { mask: true })
  await pollCondition(
    poll,
    async () =>
      (await fieldValue(input, platform)) === value || (await input.getText()) === value,
    (matches) => matches === true,
    {
      timeout: 15_000,
      interval: 250,
      log: `Waiting for ${testId} to hold value`,
      error: `${testId}_fill_mismatch`,
    }
  )
}

/**
 * Replaces `maestro/story65/signin-request.yaml` and `signin-verify.yaml`. Signs in through
 * the real email and code screens on the open device connection and returns to `tab-home`.
 */
export async function signInMember(
  session,
  {
    email,
    getCode,
    locale = 'en-US',
    poll,
    settingsTimeout = 60_000,
    codeTimeout = 30_000,
  }
) {
  if (typeof email !== 'string' || !email.includes('@'))
    throw new Error('sign_in_email_required')
  if (typeof getCode !== 'function') throw new Error('sign_in_code_reader_required')
  const { screen, platform = 'android' } = session
  const id = (name) => screen.getByTestId(name)

  await openApp(session, { poll })
  await setLocale(session, { locale })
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
  await expect(id('signin-screen')).toBeVisible()

  const submit = id('signin-submit')
  await expect(submit).toHaveText('Send sign-in code')
  await expect(submit).toBeDisabled()
  await fillPrivately(session, 'signin-email-input', email, poll)
  await expect(submit).toBeEnabled()
  const requestedAt = Date.now()
  await submit.tap()
  await expect(id('signin-status')).toHaveText('Check your email for the sign-in code.')
  await expect(submit).toHaveText('Verify code')

  const code = await pollCondition(
    poll,
    async () => (await getCode(email, requestedAt)) ?? null,
    (issued) => typeof issued === 'string' && /^\d{6,10}$/.test(issued),
    {
      timeout: codeTimeout,
      interval: 500,
      log: 'Waiting for owned sign-in code',
      error: 'sign_in_code_missing',
    }
  )
  await fillPrivately(session, 'signin-code-input', code, poll)
  await expect(submit).toBeEnabled()
  await submit.tap()

  await expect(id('notification-settings-screen')).toBeVisible()
  const controls = screen.getByRole('switch', { name: 'Engagement notifications' })
  const retry = id('notification-settings-retry')
  await expect(controls).toBeVisible({ timeout: settingsTimeout })
  await expect(retry).not.toBeVisible()
  await id('app-top-bar-back').tap()
  await expect(id('tab-home')).toBeVisible()
}

/** Visits every primary tab and returns to Home, asserting each destination screen. */
export async function openTabs(session) {
  const { screen } = session
  for (const tab of ['wardrobe', 'looks', 'community', 'settings']) {
    await screen.getByTestId(`tab-${tab}`).tap()
    await expect(screen.getByTestId(`${tab}-screen`)).toBeVisible()
  }
  await screen.getByTestId('tab-home').tap()
  await expect(screen.getByTestId('tab-home')).toBeVisible()
}

/** Waits until the composer preview is loaded and returns its digest (null on Release). */
export async function waitForLoadedPreview(
  screen,
  { timeout = 25_000, excludeDigest = null, expectedDigest = null, poll } = {}
) {
  return pollCondition(
    poll,
    async () => {
      const state = readPreviewDigestFromTree(await screen.viewTree())
      if (!state.loaded) return null
      if (excludeDigest && state.digest === excludeDigest) return null
      if (expectedDigest && state.digest !== expectedDigest) return null
      return state
    },
    (state) => state !== null,
    {
      timeout,
      interval: 250,
      log: 'Waiting for share card preview to load',
      error: 'share_card_preview_did_not_load',
    }
  )
}

/**
 * Replaces `maestro/subflows/open-today-outfit-details.yaml`. Opens Today and expands the
 * outfit details section if collapsed, asserting the expanded marker or comfort notes.
 */
export async function expandTodayOutfitDetails(session, { timeout = 25_000 } = {}) {
  const { screen } = session
  const id = (name) => screen.getByTestId(name)
  await id('tab-home').tap()
  await expect(id('tab-home')).toBeVisible()

  const details = id('today-outfit-details')
  await details.scrollIntoViewIfNeeded({ direction: 'down', maxSwipes: 6 })
  await expect(details).toBeVisible({ timeout })

  const collapsed = id('today-outfit-details-collapsed')
  const expanded = id('today-outfit-details-expanded')
  const comfortNotes = id('outfit-comfort-notes')
  if (await collapsed.isVisible()) {
    await details.tap()
    await expect(expanded).toBeVisible({ timeout })
  } else if (!(await expanded.isVisible()) && !(await comfortNotes.isVisible())) {
    await details.tap()
    await expect(comfortNotes).toBeVisible({ timeout })
  }
}

/**
 * Replaces `maestro/story68/open-outfit.yaml`. Opens Today, expands outfit details if collapsed,
 * verifies one share-card opener, opens the composer, and waits for the loaded preview.
 */
export async function openOutfitShareCard(session, { timeout = 25_000, poll } = {}) {
  const { screen } = session
  const id = (name) => screen.getByTestId(name)
  await expandTodayOutfitDetails(session, { timeout })

  const opener = id('outfit-share-card-open')
  await opener.scrollIntoViewIfNeeded({ direction: 'up', maxSwipes: 6 })
  await expect(opener).toHaveCount(1)
  await expect(opener).toBeVisible()
  await opener.tap()

  await expect(id('share-card-title')).toBeVisible({ timeout })
  return waitForLoadedPreview(screen, { timeout, poll })
}

/**
 * Replaces `maestro/story68/watermark.yaml`. Verifies watermark starts ON, toggles OFF and
 * confirms the preview updates, toggles ON and confirms the original composition returns.
 */
export async function toggleWatermarkRoundTrip(session, { timeout = 20_000, poll } = {}) {
  const { screen } = session
  const id = (name) => screen.getByTestId(name)
  const initial = await waitForLoadedPreview(screen, { timeout, poll })
  const toggle = id('share-card-watermark')
  await expect(toggle).toBeVisible()
  await expect(toggle).toBeChecked()

  await toggle.tap()
  await expect(toggle).not.toBeChecked()
  const toggled = await waitForLoadedPreview(screen, {
    timeout,
    excludeDigest: initial.digest,
    poll,
  })

  await toggle.tap()
  await expect(toggle).toBeChecked()
  const restored = await waitForLoadedPreview(screen, {
    timeout,
    expectedDigest: initial.digest,
    poll,
  })
  await expect(id('share-card-save')).toBeVisible()
  await expect(id('share-card-save')).toBeEnabled()
  return {
    initialDigest: initial.digest,
    toggledDigest: toggled.digest,
    restoredDigest: restored.digest,
  }
}

/**
 * Replaces `maestro/story68/save.yaml`. Taps Save, accepts any OS photo permission prompt,
 * and waits for the saved feedback while the approved preview stays visible.
 */
export async function saveShareCard(
  session,
  { copy = DEFAULT_SHARE_COPY, timeout = 20_000, poll } = {}
) {
  const { screen } = session
  const id = (name) => screen.getByTestId(name)
  const saveButton = id('share-card-save')
  await saveButton.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await expect(saveButton).toBeVisible()
  await expect(saveButton).toBeEnabled()

  const onDialog = async (dialog) => {
    await dialog.accept()
  }
  screen.on('dialog', onDialog)
  try {
    await saveButton.tap()
    await expect(id('share-card-feedback')).toHaveText(copy.saved, { timeout })
  } finally {
    screen.off('dialog', onDialog)
  }
  await expect(id('share-card-error')).not.toBeVisible()
  return waitForLoadedPreview(screen, { timeout, poll })
}

/**
 * Replaces `maestro/story68/share-sheet.yaml`. Opens the real Android chooser, cancels with
 * Back, and asserts the app shows the cancelled state with Share and Save intact.
 */
export async function cancelShareSheet(
  session,
  { copy = DEFAULT_SHARE_COPY, timeout = 20_000, poll } = {}
) {
  const { device, screen, bundleId } = session
  const id = (name) => screen.getByTestId(name)
  await expect(id('share-card-share')).toBeVisible({ timeout })
  await expect(screen.getByText(copy.shareClosed, { exact: true })).not.toBeVisible()

  await cancelAndroidShareSheet({ device, screen, bundleId, timeout, poll })

  await expect(id('share-card-feedback')).toHaveText(copy.shareClosed, { timeout })
  await expect(screen.getByText(copy.shared, { exact: true })).not.toBeVisible()
  await expect(id('share-card-error')).not.toBeVisible()
  await expect(id('share-card-share')).toBeVisible()
  await expect(id('share-card-share')).toBeEnabled()
  await expect(id('share-card-save')).toBeVisible()
  await expect(id('share-card-save')).toBeEnabled()
  return waitForLoadedPreview(screen, { timeout, poll })
}

/**
 * Opens the real Android chooser, picks `receiverLabel`, and waits for the composer to settle
 * back in front without an error.
 */
export async function chooseShareReceiver(
  session,
  { receiverLabel = DEFAULT_RECEIVER_LABEL, timeout = 20_000, maxSwipes = 3, poll } = {}
) {
  const { device, screen, bundleId } = session
  const id = (name) => screen.getByTestId(name)

  await chooseAndroidShareReceiver({
    device,
    screen,
    bundleId,
    receiverLabel,
    maxSwipes,
    timeout,
    poll,
  })

  await expect(id('share-card-title')).toBeVisible({ timeout })
  await expect(id('share-card-error')).not.toBeVisible()
  await expect(id('share-card-share')).toBeVisible()
  await expect(id('share-card-share')).toBeEnabled()
  await expect(id('share-card-save')).toBeVisible()
  await expect(id('share-card-save')).toBeEnabled()
  return waitForLoadedPreview(screen, { timeout, poll })
}

/** Replaces `maestro/story68/cancel.yaml`. Closes the share card composer and returns to Home. */
export async function closeShareCard(session, { timeout = 15_000 } = {}) {
  const { screen } = session
  const id = (name) => screen.getByTestId(name)
  await expect(id('share-card-title')).toBeVisible({ timeout })
  const cancel = id('share-card-cancel')
  await cancel.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await cancel.tap()
  await expect(id('share-card-title')).not.toBeVisible({ timeout })
  await expect(id('tab-home')).toBeVisible({ timeout })
}

/** Maps Maestro flow paths one-for-one to Mobilewright step functions on one open connection. */
export const MAESTRO_STEP_MAP = Object.freeze({
  'maestro/story65/open-app.yaml': openApp,
  'maestro/story65/set-locale.yaml': setLocale,
  'maestro/story68/open-outfit.yaml': openOutfitShareCard,
  'maestro/story68/watermark.yaml': toggleWatermarkRoundTrip,
  'maestro/story68/save.yaml': saveShareCard,
  'maestro/story68/share-sheet.yaml': cancelShareSheet,
  'maestro/story68/share-chosen.yaml': chooseShareReceiver,
  'maestro/story68/cancel.yaml': closeShareCard,
})

function normalizeFlowName(flow) {
  const trimmed = String(flow ?? '').replace(/^\.\//, '')
  return trimmed.startsWith('maestro/') ? trimmed : `maestro/${trimmed}`
}

/** Runs one mapped Maestro flow name against the open Mobilewright session. */
export async function runStep(session, flow, options = {}) {
  const normalized = normalizeFlowName(flow)
  const step = MAESTRO_STEP_MAP[normalized]
  if (!step) throw new Error(`unknown_native_step:${flow}`)
  return step(session, options)
}

/**
 * Creates a drop-in replacement for `maestro(flow, options)` backed by one open Mobilewright
 * device connection, so Node scripts can interleave `adb` commands between steps.
 */
export function createStepRunner(session, defaults = {}) {
  const run = (flow, options = {}) => runStep(session, flow, { ...defaults, ...options })
  run.session = session
  run.steps = MAESTRO_STEP_MAP
  return run
}
