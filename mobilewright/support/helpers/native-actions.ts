import type { Device, Screen } from '@mobilewright/core'
import type { GarmentMaterial, MobileRuntime } from '../mobile-runtime-fixture'

export type RecurseFixtureFn = <T>(
  command: () => Promise<T>,
  predicate: (value: T) => boolean,
  options?: Record<string, unknown>
) => Promise<T>

export const MAX_SETTINGS_SWIPES = 5
export const MAX_TAG_EDITOR_SWIPES = 6
export const MAX_WARDROBE_SWIPES = 8
export const FIELD_SYNC_TIMEOUT_MS = 15_000
export const FIELD_SYNC_INTERVAL_MS = 250
export const OTP_POLL_TIMEOUT_MS = 30_000
export const OTP_POLL_INTERVAL_MS = 500
export const PREFERENCES_LOAD_TIMEOUT_MS = 60_000
export const RELAUNCH_READY_TIMEOUT_MS = 30_000

export const MATERIAL_LABELS: Record<GarmentMaterial, string> = {
  cotton: 'Cotton',
  wool: 'Wool',
}

export interface FillFieldOptions {
  screen: Screen
  recurse: RecurseFixtureFn
  mobileRuntime: MobileRuntime
  testId: string
  value: string
}

/**
 * Pure UI action helper: fills a masked native input, records non-sensitive timing/focus
 * telemetry, polls via playwright-utils recurse without ever exposing raw field values, and
 * dismisses the software keyboard.
 */
export async function fillMaskedField({
  screen,
  recurse,
  mobileRuntime,
  testId,
  value,
}: FillFieldOptions) {
  const input = screen.getByTestId(testId)
  const start = Date.now()
  await input.fill(value, { mask: true })
  const fillMs = Date.now() - start
  mobileRuntime.mark(`${testId}-filled`, {
    fillMs,
    focused: await input.isFocused(),
    keyboard: await screen.keyboard.isVisible(),
  })
  await recurse(
    async () => {
      const actual =
        mobileRuntime.platform === 'ios' ? await input.getValue() : await input.getText()
      return actual === value
    },
    (matches) => matches === true,
    {
      timeout: FIELD_SYNC_TIMEOUT_MS,
      interval: FIELD_SYNC_INTERVAL_MS,
      log: `Waiting for masked field ${testId} to sync`,
      error: `Masked field ${testId} did not match expected value within ${FIELD_SYNC_TIMEOUT_MS}ms`,
    }
  )
  await screen.keyboard.hide()
  mobileRuntime.mark(`${testId}-checked`)
}

export async function relaunchStandaloneApp(device: Device, bundleId: string) {
  await device.terminateApp(bundleId)
  await device.launchApp(bundleId)
}

export async function selectGarmentMaterial(screen: Screen, target: GarmentMaterial) {
  await screen.getByTestId('garment-edit-tags').tap()
  const option = screen.getByTestId(`garment-tag-option-material-${target}`)
  await option.scrollIntoViewIfNeeded({ maxSwipes: MAX_TAG_EDITOR_SWIPES })
  await option.tap()
  const done = screen.getByTestId('garment-tag-done')
  await done.scrollIntoViewIfNeeded({ maxSwipes: MAX_TAG_EDITOR_SWIPES })
  await done.tap()
  await screen
    .getByTestId('garment-detail-material')
    .scrollIntoViewIfNeeded({ direction: 'down', maxSwipes: MAX_TAG_EDITOR_SWIPES })
}
