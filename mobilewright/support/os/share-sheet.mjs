// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { setTimeout as delay } from 'node:timers/promises'

export const ANDROID_CHOOSER_PACKAGES = Object.freeze(
  new Set(['com.android.intentresolver', 'android'])
)
const CHOOSER_IDENTIFIER = /(?:chooser|resolver)/i
export const DEFAULT_RECEIVER_LABEL = 'CC69 Receiver'

function flatten(nodes) {
  return (nodes ?? []).flatMap((node) => [node, ...flatten(node.children)])
}

/** True when an Android view tree contains a system chooser or intent-resolver node. */
export function isAndroidChooserTree(nodes) {
  return flatten(nodes).some((node) => CHOOSER_IDENTIFIER.test(node?.identifier ?? ''))
}

/** True when the reported foreground app belongs to Android's system share sheet. */
export function isAndroidChooserForeground(appInfo) {
  return ANDROID_CHOOSER_PACKAGES.has(appInfo?.bundleId ?? '')
}

/** Finds a node in the view tree whose text or label matches `label` exactly. */
export function findShareSheetTarget(nodes, label) {
  return flatten(nodes).find((node) => node?.text === label || node?.label === label)
}

/**
 * Default polling fallback for plain Node runners outside Playwright. Specs pass `recurse` from
 * `@seontechnologies/playwright-utils` as the `poll` option.
 */
async function defaultPoll(command, predicate, { timeout, interval, error }) {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await command()
    if (predicate(value)) return value
    if (Date.now() >= deadline) throw new Error(error)
    await delay(interval)
  }
}

async function pollUntil(poll, command, predicate, options) {
  if (poll) return poll(command, predicate, options)
  return defaultPoll(command, predicate, options)
}

/** Waits until Android's system share chooser is in front or present in the view tree. */
export async function waitForAndroidChooser({
  device,
  screen,
  timeout = 15_000,
  interval = 250,
  poll,
}) {
  await pollUntil(
    poll,
    async () => {
      const foreground = await device.getForegroundApp().catch(() => null)
      if (isAndroidChooserForeground(foreground)) return true
      const tree = await screen.viewTree().catch(() => [])
      return isAndroidChooserTree(tree)
    },
    (open) => open === true,
    {
      timeout,
      interval,
      log: 'Waiting for Android share chooser to open',
      error: 'android_share_chooser_did_not_open',
    }
  )
}

/** Waits until Android's share chooser closes and the app under test is in front again. */
export async function waitForChooserClosed({
  device,
  screen,
  bundleId,
  timeout = 15_000,
  interval = 250,
  poll,
}) {
  await pollUntil(
    poll,
    async () => {
      const foreground = await device.getForegroundApp().catch(() => null)
      if (bundleId && foreground?.bundleId && foreground.bundleId !== bundleId)
        return false
      const tree = await screen.viewTree().catch(() => [])
      return !isAndroidChooserTree(tree)
    },
    (closed) => closed === true,
    {
      timeout,
      interval,
      log: 'Waiting for Android share chooser to close',
      error: 'android_share_chooser_did_not_close',
    }
  )
}

/** Taps the composer's Share button and waits for Android's real system chooser to appear. */
export async function openAndroidShareSheet({ device, screen, timeout = 15_000, poll }) {
  const shareButton = screen.getByTestId('share-card-share')
  await shareButton.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await shareButton.tap()
  await waitForAndroidChooser({ device, screen, timeout, poll })
}

/** Opens the real Android share chooser, dismisses it with Back, and waits for the app return. */
export async function cancelAndroidShareSheet({
  device,
  screen,
  bundleId,
  timeout = 15_000,
  poll,
}) {
  await openAndroidShareSheet({ device, screen, timeout, poll })
  await screen.goBack()
  await waitForChooserClosed({ device, screen, bundleId, timeout, poll })
}

/**
 * Opens the real Android share chooser, locates `receiverLabel` (swiping up if below the fold),
 * taps it, and waits for the app under test to return to the foreground.
 */
export async function chooseAndroidShareReceiver({
  device,
  screen,
  bundleId,
  receiverLabel = DEFAULT_RECEIVER_LABEL,
  maxSwipes = 3,
  timeout = 20_000,
  poll,
}) {
  await openAndroidShareSheet({ device, screen, timeout, poll })
  const target = screen.getByText(receiverLabel, { exact: true })
  for (let swipe = 0; swipe < maxSwipes; swipe++) {
    if (await target.isVisible()) break
    await screen.swipe('up')
  }
  await target.tap({ timeout })
  await waitForChooserClosed({ device, screen, bundleId, timeout, poll })
}
