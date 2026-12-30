// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import fs from 'node:fs'
import path from 'node:path'
import {
  SHARE_RECEIVER_APK,
  SHARE_RECEIVER_PACKAGE,
} from '../../../scripts/lib/story69-share-sheet.mjs'
import {
  adbFor,
  approvedCard,
  emptyReceiver,
  libraryPictures,
  removePicture,
  verifyReceivedCard,
  verifySavedCard,
} from '../../native/evidence.mjs'
import {
  cancelShare,
  closeCard,
  openOutfitCard,
  saveCard,
  shareWithReceiver,
  toggleWatermark,
} from '../../native/steps.mjs'
import { expect, log, test as base } from '../../support/merged-fixtures'

const adb = adbFor(process.env.MW_TARGET ?? '')

interface Card {
  /** The hash of the card the API draws for this member's outfit of today. */
  digestOf: (options: { watermark: boolean }) => Promise<string>
}

const test = base.extend<{ card: Card; receiver: void; library: string[] }>({
  card: async ({ apiRequest, member }, use) => {
    const headers = { Authorization: `Bearer ${member.accessToken}` }
    await use({
      async digestOf({ watermark }) {
        const ritual = await apiRequest<{
          data: { outfits: { id: string; scenario: string }[] }
        }>({ method: 'GET', path: '/api/v1/ritual', headers })
        expect(ritual.status, "today's outfits").toBe(200)
        const outfit = ritual.body.data.outfits.find(
          ({ scenario }) => scenario === 'morning'
        )
        const preview = await apiRequest<{ data: { sha256: string } }>({
          method: 'POST',
          path: '/api/v1/share-cards/prepare',
          headers,
          body: {
            source: { kind: 'outfit', recommendationId: outfit?.id },
            locale: 'en-US',
            watermark,
            purpose: 'preview',
          },
        })
        expect(preview.status, 'the card of the outfit').toBe(200)
        return preview.body.data.sha256
      },
    })
  },
  /** The test receiver app, installed for one test. It keeps the last file it was sent. */
  receiver: async ({ device: _app }, use) => {
    const apk =
      process.env.MW_SHARE_RECEIVER_APK ?? path.resolve('..', SHARE_RECEIVER_APK)
    if (!fs.existsSync(apk)) throw new Error('share_receiver_apk_missing')
    await adb('install', '-r', '-t', apk)
    try {
      await emptyReceiver(adb)
      await use()
    } finally {
      await adb('uninstall', SHARE_RECEIVER_PACKAGE)
    }
  },
  /** The pictures on the phone before the test. What the test adds is deleted again. */
  library: async ({ device: _app }, use) => {
    const before = await libraryPictures(adb)
    await use(before)
    const after = await libraryPictures(adb)
    for (const added of after.filter((file) => !before.includes(file)))
      await removePicture(adb, added)
  },
})

test.describe('a share card', () => {
  test(
    'is saved to the phone as the card the member approved',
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
      platform,
      bundleId,
      backend,
      card,
      library,
      signIn,
      saveScreenshot,
    }) => {
      const app = { device, screen, platform: platform!, bundleId: bundleId! }
      await signIn()

      await log.step('Open the card of today and turn its watermark off and on')
      await openOutfitCard(app)
      await toggleWatermark(app)

      await log.step('Save it')
      await saveCard(app)
      await expect(screen.getByTestId('share-card-feedback')).toHaveText(
        'Saved to photos'
      )
      saveScreenshot('share-card-saved', await screen.screenshot({ format: 'png' }))

      await log.step('Compare the picture in the library with the approved card')
      const approved = approvedCard(backend.directory)
      expect(approved, 'the card the app approved is the one with the watermark').toBe(
        await card.digestOf({ watermark: true })
      )
      expect(await card.digestOf({ watermark: false })).not.toBe(approved)
      await verifySavedCard(adb, {
        before: library,
        digest: approved,
        appId: app.bundleId,
        release: true,
      })

      await closeCard(app)
    }
  )

  test(
    'stays open when the member closes the share sheet',
    {
      tag: '@P1',
      annotation: [{ type: 'evidence', description: 'share-card-cancelled' }],
    },
    async ({ device, screen, platform, bundleId, signIn, saveScreenshot }) => {
      const app = { device, screen, platform: platform!, bundleId: bundleId! }
      await signIn()
      await openOutfitCard(app)

      await cancelShare(app)
      await expect(screen.getByTestId('share-card-feedback')).toHaveText(
        'Share closed. Your card is still here.'
      )
      saveScreenshot('share-card-cancelled', await screen.screenshot({ format: 'png' }))

      await closeCard(app)
    }
  )

  test(
    'reaches the app the member picks, byte for byte',
    {
      tag: '@P1',
      annotation: [{ type: 'evidence', description: 'share-card-sent' }],
    },
    async ({
      device,
      screen,
      platform,
      bundleId,
      card,
      receiver: _installed,
      signIn,
      saveScreenshot,
    }) => {
      const app = { device, screen, platform: platform!, bundleId: bundleId! }
      await signIn()
      await openOutfitCard(app)

      await shareWithReceiver(app)
      await verifyReceivedCard(adb, await card.digestOf({ watermark: true }))
      await expect(screen.getByTestId('share-card-feedback')).toHaveText(
        'Sent to the app you chose.'
      )
      saveScreenshot('share-card-sent', await screen.screenshot({ format: 'png' }))

      await closeCard(app)
    }
  )
})
