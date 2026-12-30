// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SHARE_RECEIVER_APK,
  SHARE_RECEIVER_PACKAGE,
} from '../../../scripts/lib/story69-share-sheet.mjs'
import {
  clearAndroidReceiverArtifact,
  clearSavedCardRecord,
  listAndroidSavedShareCards,
  readAndroidReceiverArtifact,
  readApprovedReleaseDigest,
  verifyAndroidReceivedShareCard,
  verifyAndroidSavedShareCard,
} from '../../native/evidence.mjs'
import {
  DEFAULT_SHARE_COPY,
  cancelShareSheet,
  chooseShareReceiver,
  closeShareCard,
  openOutfitShareCard,
  saveShareCard,
  toggleWatermarkRoundTrip,
} from '../../native/steps.mjs'
import { expect, log, test } from '../../support/merged-fixtures'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const RECEIVER_APK_CANDIDATES = [
  process.env.MW_SHARE_RECEIVER_APK,
  path.join(ROOT, SHARE_RECEIVER_APK),
  path.join(ROOT, 'test-results/native-apks/test-receiver-debug.apk'),
].filter((candidate): candidate is string => Boolean(candidate))

function androidSerial(): string {
  const serial = process.env.MW_TARGET
  if (!serial || !/^emulator-\d{4}$/.test(serial))
    throw new Error('android_emulator_serial_required')
  return serial
}

function adb(serial: string, ...args: string[]): string {
  return execFileSync('adb', ['-s', serial, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function isReceiverInstalled(serial: string): boolean {
  return adb(serial, 'shell', 'pm', 'list', 'packages', SHARE_RECEIVER_PACKAGE).includes(
    `package:${SHARE_RECEIVER_PACKAGE}`
  )
}

function resolveReceiverApk(): string {
  const found = RECEIVER_APK_CANDIDATES.find((file) => fs.existsSync(file))
  if (!found) throw new Error('share_receiver_apk_missing')
  return found
}

interface RitualBody {
  data: { outfits: { id: string; scenario: string }[] }
}

interface PrepareBody {
  data: { sha256: string }
}

interface CapabilitiesBody {
  data: { nativeShare: boolean }
}

test.describe('Share card export and native share sheet', () => {
  test(
    'saves one verified PNG matching the approved preview and leaves the feature cache empty',
    {
      tag: '@P1',
      annotation: [
        { type: 'replaces', description: 'maestro/share-card-export.yaml' },
        { type: 'evidence', description: 'share-card-saved' },
      ],
    },
    async ({
      device,
      screen,
      bundleId,
      platform,
      backend,
      member,
      apiRequest,
      recurse,
      signIn,
      saveScreenshot,
    }) => {
      if (!bundleId) throw new Error('bundle_id_missing')
      const serial = androidSerial()
      const session = { device, screen, bundleId, platform }
      const authHeaders = { Authorization: `Bearer ${member.accessToken}` }

      await signIn()

      await log.step('Verify share capabilities for this member')
      const capabilities = await apiRequest<CapabilitiesBody>({
        method: 'GET',
        path: '/api/v1/share-cards/capabilities',
        headers: authHeaders,
      })
      expect(capabilities.status, 'share capabilities status').toBe(200)
      expect(capabilities.body.data.nativeShare, 'nativeShare capability').toBe(true)

      await log.step('Open the outfit share card and verify watermark round trip')
      const opened = await openOutfitShareCard(session, { poll: recurse })
      expect(opened.loaded, 'initial share card preview loaded').toBe(true)
      await toggleWatermarkRoundTrip(session, { poll: recurse })
      await expect(screen.getByTestId('share-card-watermark')).toBeChecked()

      await log.step('Capture pre-save device library baseline and save the card')
      const beforePaths = listAndroidSavedShareCards({ device: serial })
      clearSavedCardRecord(backend.directory)
      const settled = await saveShareCard(session, { poll: recurse })
      await expect(screen.getByTestId('share-card-feedback')).toHaveText(
        DEFAULT_SHARE_COPY.saved
      )
      await expect(screen.getByTestId('share-card-error')).not.toBeVisible()

      const expectedSha256 =
        settled.digest ?? readApprovedReleaseDigest(backend.directory)
      expect(expectedSha256, 'approved preview digest format').toMatch(/^[a-f0-9]{64}$/)

      await log.step('Verify saved PNG hash, asset count, and empty feature cache')
      const proof = await verifyAndroidSavedShareCard({
        device: serial,
        appId: bundleId,
        release: settled.digest === null,
        beforePaths,
        expectedSha256,
      })
      expect(proof.exactOneNewAsset, 'exactly one new saved PNG').toBe(true)
      expect(proof.featureCacheEmpty, 'feature cache empty after save').toBe(true)
      expect(proof.sha256, 'saved PNG matches approved preview').toBe(expectedSha256)
      expect(proof.bytes, 'saved PNG byte size').toBeGreaterThan(0)

      saveScreenshot('share-card-saved', await screen.screenshot({ format: 'png' }))
      await closeShareCard(session)
      await expect(screen.getByTestId('share-card-title')).not.toBeVisible()
      await expect(screen.getByTestId('tab-home')).toBeVisible()
    }
  )

  test(
    'cancels the real Android share sheet and restores composer actions',
    {
      tag: '@P1',
      annotation: [{ type: 'evidence', description: 'share-card-cancelled' }],
    },
    async ({ device, screen, bundleId, platform, recurse, signIn, saveScreenshot }) => {
      if (!bundleId) throw new Error('bundle_id_missing')
      const session = { device, screen, bundleId, platform }

      await signIn()

      await log.step('Open the outfit share card and verify no cancelled feedback yet')
      const opened = await openOutfitShareCard(session, { poll: recurse })
      expect(opened.loaded, 'share card preview loaded').toBe(true)
      await expect(
        screen.getByText(DEFAULT_SHARE_COPY.shareClosed, { exact: true })
      ).not.toBeVisible()

      await log.step('Open the real Android chooser and cancel with Back')
      await cancelShareSheet(session, { poll: recurse })
      await expect(screen.getByTestId('share-card-feedback')).toHaveText(
        DEFAULT_SHARE_COPY.shareClosed
      )
      await expect(screen.getByTestId('share-card-error')).not.toBeVisible()
      await expect(screen.getByTestId('share-card-share')).toBeEnabled()
      await expect(screen.getByTestId('share-card-save')).toBeEnabled()

      saveScreenshot('share-card-cancelled', await screen.screenshot({ format: 'png' }))
      await closeShareCard(session)
      await expect(screen.getByTestId('share-card-title')).not.toBeVisible()
    }
  )

  test(
    'delivers exact approved PNG bytes to a chosen receiver app through the share sheet',
    {
      tag: '@P1',
      annotation: [{ type: 'evidence', description: 'share-card-receiver-return' }],
    },
    async ({
      device,
      screen,
      bundleId,
      platform,
      member,
      apiRequest,
      recurse,
      signIn,
      saveScreenshot,
    }) => {
      if (!bundleId) throw new Error('bundle_id_missing')
      const serial = androidSerial()
      const session = { device, screen, bundleId, platform }
      const authHeaders = { Authorization: `Bearer ${member.accessToken}` }

      const preinstalled = isReceiverInstalled(serial)
      if (!preinstalled) adb(serial, 'install', '-r', '-t', resolveReceiverApk())

      try {
        await signIn()

        await log.step(
          'Compute the approved preview digest for the active morning outfit'
        )
        const ritual = await apiRequest<RitualBody>({
          method: 'GET',
          path: '/api/v1/ritual',
          headers: authHeaders,
        })
        expect(ritual.status, 'ritual status').toBe(200)
        const morningOutfit = ritual.body.data.outfits.find(
          (entry) => entry.scenario === 'morning'
        )
        expect(morningOutfit?.id, 'morning outfit id').toMatch(/^[A-Za-z0-9_-]+$/)

        const prepared = await apiRequest<PrepareBody>({
          method: 'POST',
          path: '/api/v1/share-cards/prepare',
          headers: authHeaders,
          body: {
            source: { kind: 'outfit', recommendationId: morningOutfit!.id },
            locale: 'en-US',
            watermark: true,
            purpose: 'preview',
          },
        })
        expect(prepared.status, 'prepare preview status').toBe(200)
        const expectedSha256 = prepared.body.data.sha256
        expect(expectedSha256, 'expected preview digest').toMatch(/^[a-f0-9]{64}$/)

        await log.step('Open the composer and prove the receiver holds no file yet')
        const opened = await openOutfitShareCard(session, { poll: recurse })
        expect(opened.loaded, 'share card preview loaded').toBe(true)
        clearAndroidReceiverArtifact({ device: serial })
        expect(
          readAndroidReceiverArtifact({ device: serial }),
          'receiver artifact absent before share'
        ).toBeNull()

        await log.step(
          'Choose CC69 Receiver in the chooser and verify received PNG bytes'
        )
        await chooseShareReceiver(session, { poll: recurse })
        await expect(screen.getByTestId('share-card-title')).toBeVisible()
        await expect(screen.getByTestId('share-card-error')).not.toBeVisible()
        const received = await verifyAndroidReceivedShareCard({
          device: serial,
          expectedSha256,
        })
        expect(received.sha256, 'received PNG matches preview').toBe(expectedSha256)
        expect(received.bytes, 'received PNG size').toBeGreaterThan(0)

        saveScreenshot(
          'share-card-receiver-return',
          await screen.screenshot({ format: 'png' })
        )
        await closeShareCard(session)
        await expect(screen.getByTestId('share-card-title')).not.toBeVisible()
      } finally {
        if (!preinstalled && isReceiverInstalled(serial)) {
          adb(serial, 'uninstall', SHARE_RECEIVER_PACKAGE)
        }
      }
    }
  )
})
