/**
 * Runs `maestro check-syntax` over the flows this journey added or restructured. The Maestro CLI
 * is installed after the node test gate runs, so a test that needed it would have to skip, and a
 * skipped test fails the gate. The iOS build job runs this once the pinned CLI is installed.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MAESTRO_BIN } from '../maestro-version.mjs'

export const CHECKED_FLOWS = Object.freeze([
  'maestro/story65/open-app.yaml',
  'maestro/story65/open-notification-settings.yaml',
  'maestro/story65/open-signin.yaml',
  'maestro/story65/session-signout.yaml',
  'maestro/story65/set-locale.yaml',
  'maestro/story65/signin-request.yaml',
  'maestro/story65/signin-verify.yaml',
  'maestro/story65/wait-notification-settings.yaml',
  'maestro/story67/teaser-signout.yaml',
  'maestro/story68/position-outfit-open.yaml',
  'maestro/story68/tap-outfit-open.yaml',
  'maestro/story68/settings.yaml',
  'maestro/story68/wait-os-settings-ios.yaml',
  'maestro/story68/open-outfit.yaml',
  'maestro/story68/open-post.yaml',
  'maestro/story68/cancel.yaml',
  'maestro/story68/close-post-share.yaml',
  'maestro/story68/cover-community-faces.yaml',
  'maestro/story68/share-covered-community-android.yaml',
  'maestro/story68/save-covered-community.yaml',
  'maestro/story68/dismiss-share-card.yaml',
  'maestro/story68/preparing-cancel.yaml',
  'maestro/story68/expo-go-open.yaml',
  'maestro/story68/expo-go-unavailable.yaml',
  'maestro/story68/release-open-outfit.yaml',
  'maestro/story68/rapid-ready-outfit.yaml',
  'maestro/story68/rapid-watermark-held.yaml',
  'maestro/story68/toggle-once.yaml',
  'maestro/story68/watermark.yaml',
  'maestro/story68/tap-save.yaml',
  'maestro/story68/permanent.yaml',
  'maestro/story68/save.yaml',
  'maestro/story68/denied.yaml',
  'maestro/story68/failure.yaml',
  'maestro/story68/precommit-cancel.yaml',
  'maestro/story68/pending.yaml',
  'maestro/story68/release-watermark-off.yaml',
  'maestro/story68/prefs-failed.yaml',
  'maestro/story68/signout.yaml',
  'maestro/story68/community-draft-background-ios.yaml',
  'maestro/story68/tap-share.yaml',
  'maestro/story68/share-completed.yaml',
  'maestro/story68/share-chosen.yaml',
  'maestro/story68/share-closed.yaml',
  'maestro/story68/share-not-confirmed.yaml',
  'maestro/story68/share-failed.yaml',
  'maestro/story68/share-unavailable.yaml',
  'maestro/story68/share-other.yaml',
  'maestro/story68/share-sheet.yaml',
  // Story 6.15 S2-06: the dev-client network-timeout check, run on a device outside the suite.
  'maestro/network-timeout/dev-client-timeout.yaml',
  // Story 6.15 D15: the RevenueCat Test Store journey (scripts/run-test-store-journey.mjs).
  'maestro/test-store/assert-entitled.yaml',
  'maestro/test-store/assert-unpaid.yaml',
  'maestro/test-store/open-premium.yaml',
  'maestro/test-store/open-sheet.yaml',
  'maestro/test-store/purchase-cancel.yaml',
  'maestro/test-store/purchase-failure.yaml',
  'maestro/test-store/purchase-success-webhook.yaml',
  'maestro/test-store/purchase-success.yaml',
  'maestro/test-store/purchase-unsynced.yaml',
  'maestro/test-store/restore-rejected.yaml',
  'maestro/test-store/restore-success.yaml',
  // Story 6.15 F-00i: the text layout probe fixture (scripts/run-live-font-proof.mjs).
  'maestro/live-font/text-clip-fixture.yaml',
  'maestro/live-font/compact-home-figure.yaml',
  // Story 6.15b review finding 7 (learning path Step 111): the D13 upgrade journey
  // (scripts/run-upgrade-journey.mjs).
  'maestro/upgrade/prepare.yaml',
  'maestro/upgrade/prepare-ios.yaml',
  'maestro/upgrade/home-ritual.yaml',
  'maestro/upgrade/cached-ritual.yaml',
  'maestro/upgrade/refresh-ritual.yaml',
  'maestro/upgrade/session.yaml',
  'maestro/upgrade/open-language.yaml',
  'maestro/upgrade/locale.yaml',
  'maestro/upgrade/theme.yaml',
  'maestro/upgrade/theme-ios.yaml',
  'maestro/upgrade/deep-link.yaml',
  'maestro/upgrade/resume.yaml',
  // Story 8.17 AC17: the account deletion journey (scripts/lib/native-account-deletion.mjs).
  'maestro/account-deletion/request-code.yaml',
  'maestro/account-deletion/confirm.yaml',
  'maestro/account-deletion/signup-request.yaml',
  'maestro/account-deletion/signup-finish.yaml',
])

// The pinned install on CI, the PATH binary on a developer machine.
const defaultBinary = () => (fs.existsSync(MAESTRO_BIN) ? MAESTRO_BIN : 'maestro')

export function checkFlows(flows = CHECKED_FLOWS, binary = defaultBinary()) {
  const failures = []
  for (const flow of flows) {
    const result = spawnSync(binary, ['check-syntax', flow], {
      encoding: 'utf8',
      env: { ...process.env, MAESTRO_APP_ID: 'app' },
    })
    if (result.status !== 0)
      failures.push(
        `${flow}: ${`${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`.trim().slice(0, 300)}`
      )
  }
  return failures
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const failures = checkFlows()
  if (failures.length) {
    console.error(failures.join('\n'))
    process.exitCode = 1
  } else console.log(`Maestro accepted ${CHECKED_FLOWS.length} flows.`)
}
