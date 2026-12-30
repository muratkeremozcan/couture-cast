// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import type { Device, Screen } from '@mobilewright/core'
import type { Recurse } from '../actions/text'
import {
  ANDROID_CHOOSER_PACKAGES,
  DEFAULT_RECEIVER_LABEL,
  cancelAndroidShareSheet as cancelRaw,
  chooseAndroidShareReceiver as chooseRaw,
  findShareSheetTarget,
  isAndroidChooserForeground,
  isAndroidChooserTree,
  openAndroidShareSheet as openRaw,
  waitForAndroidChooser as waitForOpenRaw,
  waitForChooserClosed as waitForCloseRaw,
} from './share-sheet.mjs'

export {
  ANDROID_CHOOSER_PACKAGES,
  DEFAULT_RECEIVER_LABEL,
  findShareSheetTarget,
  isAndroidChooserForeground,
  isAndroidChooserTree,
}

export interface ShareSheetContext {
  device: Device
  screen: Screen
  bundleId: string
  recurse: Recurse
  timeout?: number
}

export async function waitForAndroidChooser({
  device,
  screen,
  recurse,
  timeout,
}: Omit<ShareSheetContext, 'bundleId'>) {
  await waitForOpenRaw({ device, screen, timeout, poll: recurse })
}

export async function waitForChooserClosed({
  device,
  screen,
  bundleId,
  recurse,
  timeout,
}: ShareSheetContext) {
  await waitForCloseRaw({ device, screen, bundleId, timeout, poll: recurse })
}

export async function openAndroidShareSheet({
  device,
  screen,
  recurse,
  timeout,
}: Omit<ShareSheetContext, 'bundleId'>) {
  await openRaw({ device, screen, timeout, poll: recurse })
}

export async function cancelAndroidShareSheet({
  device,
  screen,
  bundleId,
  recurse,
  timeout,
}: ShareSheetContext) {
  await cancelRaw({ device, screen, bundleId, timeout, poll: recurse })
}

export async function chooseAndroidShareReceiver({
  device,
  screen,
  bundleId,
  recurse,
  receiverLabel = DEFAULT_RECEIVER_LABEL,
  maxSwipes = 3,
  timeout,
}: ShareSheetContext & { receiverLabel?: string; maxSwipes?: number }) {
  await chooseRaw({
    device,
    screen,
    bundleId,
    receiverLabel,
    maxSwipes,
    timeout,
    poll: recurse,
  })
}
