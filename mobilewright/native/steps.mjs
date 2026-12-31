// The steps of the native journeys, one for each Maestro flow a runner calls today. Each works on an
// open app and connection, so a runner can use `adb` or `simctl` between two of them. A spec can
// call them too: `{ device, screen, phone, platform, bundleId }` are its own fixtures.
// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { createHash } from 'node:crypto'
import { expect } from '@mobilewright/test'
import { chooseLocale } from '../support/actions/locale.ts'
import { openTab } from '../support/actions/navigation.ts'
import { scrollDownTo } from '../support/actions/scroll.ts'
import { fillPrivately } from '../support/actions/text.ts'
import {
  chooseInShareSheet,
  closeShareSheet,
  openShareSheet,
} from '../support/os/share-sheet.mjs'
import { poll } from '../support/poll.mjs'

/**
 * @typedef {{
 *   device: import('@mobilewright/core').Device,
 *   screen: import('@mobilewright/core').Screen,
 *   phone: Pick<import('../support/os/phone').Phone, 'waitForTouch'>,
 *   platform: string,
 *   bundleId: string,
 * }} App
 */

/** The first bundle of a debug app comes from Metro. */
const FIRST_LOAD_MS = 60_000
/** The first read of a new member's notification settings is slow. */
const SETTINGS_LOAD_MS = 60_000
/** The API draws every preview, and checks the card again before a save or a share. */
const CARD_MS = 25_000

const RECEIVER = 'CC69 Receiver'
const CARD = /^share-card-preview-loaded(?:-([a-f0-9]{64}))?$/

/** Closes the developer menu, or the screen that lies over the tabs. False when there is neither. */
async function clearTheWay(screen) {
  const closers = [
    // The menu introduces itself once after an install, and opens over the app.
    [screen.getByText(/^This is the developer menu/), screen.getByText('Continue')],
    [screen.getByLabel('Performance monitor'), screen.getByLabel('Close')],
    [screen.getByTestId('app-top-bar-back'), screen.getByTestId('app-top-bar-back')],
    [screen.getByTestId('comments-close'), screen.getByTestId('comments-close')],
  ]
  for (const [sign, button] of closers)
    if (await sign.isVisible()) {
      await button.tap()
      return true
    }
  return false
}

/**
 * From any screen of the app, or its first load, to the tabs.
 * @param {App} app
 * @param {{ timeout?: number }} [options]
 */
export async function openApp({ screen }, { timeout = FIRST_LOAD_MS } = {}) {
  const home = screen.getByTestId('tab-home')
  await poll(
    async () => !(await clearTheWay(screen)) && (await home.isVisible()),
    (open) => open,
    { timeout, interval: 500, error: 'tabs_not_reached' }
  )
}

/** @param {App} app @param {{ locale: import('../support/actions/locale').Locale }} options */
export async function setLocale({ screen }, { locale }) {
  await openTab(screen, 'settings')
  await chooseLocale(screen, locale)
}

/** From the tabs: asks for a sign-in code. @param {App} app @param {{ email: string }} options */
export async function requestSignInCode({ screen, platform }, { email }) {
  const id = (name) => screen.getByTestId(name)
  await openTab(screen, 'settings')
  await id('profile-notifications-row').scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await id('profile-notifications-row').tap()
  await expect(id('notification-settings-screen')).toBeVisible()
  const openSignIn =
    platform === 'ios'
      ? screen.getByText('Sign in')
      : screen.getByType('android.widget.TextView').filter({ hasText: /^Sign in$/ })
  await expect(openSignIn).toHaveCount(1)
  await openSignIn.tap()
  const submit = id('signin-submit')
  await expect(submit).toHaveText('Send sign-in code')
  await fillPrivately({ screen, recurse: poll, platform }, 'signin-email-input', email)
  await submit.tap()
  await expect(id('signin-status')).toHaveText('Check your email for the sign-in code.')
  await expect(submit).toHaveText('Verify code')
}

/**
 * Ends on the member's own notification settings.
 * @param {App} app
 * @param {{ code: string, timeout?: number }} options
 */
export async function verifySignInCode(
  { screen, platform },
  { code, timeout = SETTINGS_LOAD_MS }
) {
  await fillPrivately({ screen, recurse: poll, platform }, 'signin-code-input', code)
  await screen.getByTestId('signin-submit').tap()
  await expect(
    screen.getByRole('switch', { name: 'Engagement notifications' })
  ).toBeVisible({ timeout })
  await expect(screen.getByTestId('notification-settings-retry')).not.toBeVisible()
}

const idsOf = (nodes) =>
  nodes.flatMap(({ identifier, children }) => [identifier ?? '', ...idsOf(children)])

/**
 * Waits until the composer shows a finished card that `wanted` accepts.
 * `digest` is the hash the debug app puts in the card's test id. The Release app names none.
 * `picture` is the hash of the card as drawn on this phone, so any app shows when its card changes.
 * @param {Pick<App, 'screen'>} app
 * @param {(card: { digest?: string, picture: string }) => boolean} [wanted]
 * @param {{ timeout?: number, error?: string }} [options]
 */
export async function shownCard(
  { screen },
  wanted = () => true,
  { timeout = CARD_MS, error = 'share_card_not_shown' } = {}
) {
  return poll(
    async () => {
      const [id, digest] =
        idsOf(await screen.viewTree())
          .map((name) => CARD.exec(name))
          .find(Boolean) ?? []
      if (!id) return
      try {
        const png = await screen.getByTestId(id).screenshot({ timeout: 1000 })
        return { digest, picture: createHash('sha256').update(png).digest('hex') }
      } catch {
        return // The card was replaced between the two reads.
      }
    },
    (card) => card !== undefined && wanted(card),
    { timeout, interval: 250, error }
  )
}

/** From the tabs: opens the share card of today's outfit. @param {App} app */
export async function openOutfitCard(app) {
  const id = (name) => app.screen.getByTestId(name)
  await id('tab-home').tap()
  const details = id('today-outfit-details')
  // Home keeps its scroll position, and the button is in its first screen.
  await details.scrollIntoViewIfNeeded({ direction: 'down' })
  // The opener is part of the details, which stay open once a member opened them.
  const opener = id('outfit-share-card-open')
  if (!(await opener.exists())) await details.tap()
  await scrollDownTo(app.device, poll, opener, {
    holder: id('outfit-recommendation-details'),
    page: id('hero-experience-scrollview'),
  })
  await expect(opener).toHaveCount(1)
  await expect(id('share-card-title')).not.toBeVisible()
  await opener.tap()
  await expect(id('share-card-title')).toBeVisible()
  return shownCard(app)
}

/**
 * Turns the watermark off and on. Another card appears, then the first one again.
 * @param {App} app
 * @param {{ timeout?: number }} [options] how long the app may take to show each card
 */
export async function toggleWatermark(app, { timeout } = {}) {
  const watermark = app.screen.getByTestId('share-card-watermark')
  await expect(watermark).toBeChecked()
  const marked = await shownCard(app)
  await watermark.tap()
  await expect(watermark).not.toBeChecked()
  const isMarked = ({ picture }) => picture === marked.picture
  const plain = await shownCard(app, (card) => !isMarked(card), { timeout })
  if (marked.digest && marked.digest === plain.digest)
    throw new Error('watermark_kept_the_card')
  await watermark.tap()
  await expect(watermark).toBeChecked()
  await shownCard(app, isMarked, { timeout })
}

/**
 * The composer after a save or a share: this message, no error, the same card, and both buttons
 * ready again. The message was not there before `act`. A Release app names no card, so the picture on
 * the phone decides there.
 */
async function settles(app, message, act, timeout) {
  const id = (name) => app.screen.getByTestId(name)
  const before = await shownCard(app)
  await expect(app.screen.getByText(message, { exact: true })).not.toBeVisible()
  await act()
  await expect(id('share-card-feedback')).toHaveText(message, { timeout: CARD_MS })
  await expect(id('share-card-error')).not.toBeVisible()
  await expect(id('share-card-save')).toBeEnabled()
  await expect(id('share-card-share')).toBeEnabled()
  await shownCard(
    app,
    ({ digest, picture }) => digest === before.digest && picture === before.picture,
    { timeout, error: 'share_card_changed' }
  )
}

const tapButton = async ({ screen }, testId) => {
  const button = screen.getByTestId(testId)
  await button.scrollIntoViewIfNeeded()
  await button.tap()
}

/**
 * Saves the card to the phone's photos, and allows that when the phone asks.
 * @param {App} app
 * @param {{ timeout?: number }} [options] how long the same card may take to show again
 */
export async function saveCard(app, { timeout } = {}) {
  const allow = (dialog) => dialog.accept()
  app.screen.on('dialog', allow)
  try {
    const save = () => tapButton(app, 'share-card-save')
    await settles(app, 'Saved to photos', save, timeout)
  } finally {
    app.screen.off('dialog', allow)
  }
}

/**
 * Opens the phone's share sheet and closes it without a choice.
 * @param {App} app
 * @param {{ timeout?: number }} [options] how long the same card may take to show again
 */
export async function cancelShare(app, { timeout } = {}) {
  await settles(
    app,
    'Share closed. Your card is still here.',
    async () => {
      await openShareSheet(app, () => tapButton(app, 'share-card-share'))
      await closeShareSheet(app)
    },
    timeout
  )
}

/**
 * Sends the card to the test receiver app through the phone's share sheet.
 * @param {App} app
 * @param {{ timeout?: number }} [options] how long the same card may take to show again
 */
export async function shareWithReceiver(app, { timeout } = {}) {
  await settles(
    app,
    'Sent to the app you chose.',
    async () => {
      await openShareSheet(app, () => tapButton(app, 'share-card-share'))
      await chooseInShareSheet(app, RECEIVER)
    },
    timeout
  )
}

/** Closes the composer. @param {App} app */
export async function closeCard(app) {
  await expect(app.screen.getByTestId('share-card-title')).toBeVisible()
  await tapButton(app, 'share-card-cancel')
  await expect(app.screen.getByTestId('share-card-title')).not.toBeVisible()
  await expect(app.screen.getByTestId('tab-home')).toBeVisible()
}

/** The step that replaces each flow. A later story adds its own flows here. */
export const STEPS = {
  'maestro/story65/open-app.yaml': openApp,
  'maestro/story65/set-locale.yaml': setLocale,
  'maestro/story65/signin-request.yaml': requestSignInCode,
  'maestro/story65/signin-verify.yaml': verifySignInCode,
  'maestro/story68/open-outfit.yaml': openOutfitCard,
  'maestro/story68/watermark.yaml': toggleWatermark,
  'maestro/story68/save.yaml': saveCard,
  'maestro/story68/share-sheet.yaml': cancelShare,
  'maestro/story68/share-chosen.yaml': shareWithReceiver,
  'maestro/story68/cancel.yaml': closeCard,
}

/**
 * Takes the place of a runner's `maestro(flow, env)`. Every step runs on the same open app.
 * @param {App} app
 * @returns {(flow: keyof typeof STEPS, options?: any) => Promise<unknown>}
 */
export const stepsOn = (app) => async (flow, options) => {
  if (!Object.hasOwn(STEPS, flow)) throw new Error(`native_step_unknown: ${flow}`)
  return STEPS[flow](app, options)
}
