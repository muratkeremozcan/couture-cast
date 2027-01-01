// Learning path Step 142: Community post specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-142-community-post-specs
import { existsSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { SHARE_RECEIVER_PACKAGE } from '../../../scripts/lib/story69-share-sheet.mjs'
import { expoGoFaceCoverFixture } from '../../../scripts/lib/story101-expo-go-fixture.mjs'
import { expectCoveredPortraits } from './portrait-pixels'
import {
  adbFor,
  emptyReceiver,
  receiverApk,
  receivedCard,
} from '../../native/evidence.mjs'
import { openShareSheet, chooseInShareSheet } from '../../support/os/share-sheet.mjs'
import { shownCard } from '../../native/steps.mjs'
import { allClimates } from '../../screens/community'
import { scrollDownTo } from '../../support/actions/scroll'
import { test as base, expect, log } from '../../support/merged-fixtures'

const adb = adbFor(process.env.MW_TARGET ?? '')
const test = base.extend<{ portrait: string; receiver: void }>({
  portrait: async ({ backend, member, own }, use) => {
    const { url, serviceRoleKey } = backend.auth() as {
      url: string
      serviceRoleKey: string
    }
    const storage = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }).storage.from('community-images')
    const seed = expoGoFaceCoverFixture(() => storage)
    try {
      const post = await backend.withPrisma(async (db) => {
        await seed.before(db, member.userId)
        return db.lookbookPost.findFirstOrThrow({
          where: { user_id: member.userId, id: { startsWith: 'story101-expo-' } },
          select: { id: true },
        })
      })
      own({ kind: 'post', id: post.id })
      await use(post.id)
    } finally {
      await backend.withPrisma((db) => seed.after(db, member.userId))
    }
  },
  receiver: async ({ device: _device }, use) => {
    if (!existsSync(receiverApk())) throw new Error('share_receiver_apk_missing')
    await adb('install', '-r', '-t', receiverApk())
    try {
      await emptyReceiver(adb)
      await use()
    } finally {
      await adb('uninstall', SHARE_RECEIVER_PACKAGE)
    }
  },
})

test(
  'both faces are covered in the edited card delivered to another Android app',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/community-share-card-face-cover.yaml' },
      { type: 'evidence', description: 'community-covered-card' },
    ],
  },
  async ({
    device,
    screen,
    phone,
    platform,
    bundleId,
    signIn,
    member,
    apiRequest,
    recurse,
    portrait,
    receiver: _receiver,
    saveScreenshot,
  }) => {
    const app = { device, screen, phone, platform: platform!, bundleId: bundleId! }
    const id = (key: string) => screen.getByTestId(key)
    const tap = async (key: string) => {
      const element = id(key)
      await scrollDownTo(device, recurse, element)
      await element.tap()
    }
    const opener = 'community-share-card-open-' + portrait
    // The composer title can flash while Android restores the post. Only the completed
    // share message identifies a composer that stayed open.
    const share = async () => {
      const button = id('share-card-share')
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeEnabled()
      await openShareSheet(app, () => button.tap())
      await chooseInShareSheet(app, 'CC69 Receiver')
      const png = await receivedCard(adb)
      const sent = screen.getByText('Sent to the app you chose.', { exact: true })
      const returned = await recurse(
        async () => {
          if (await id(opener).isVisible()) return 'detail'
          if (await sent.isVisible()) return 'sent'
          return 'pending'
        },
        (state) => state !== 'pending',
        {
          interval: 250,
          error: 'The sharing result and the Community post are both missing',
        }
      )
      if (returned === 'sent') await id('share-card-cancel').tap()
      await expect(id('share-card-title')).not.toBeVisible()
      await expect(id('community-post-detail')).toBeVisible()
      return png
    }
    await signIn()
    await log.step('Prepare the original card for comparison before editing')
    const preview = await apiRequest<{ data: { pngBase64: string } }>({
      method: 'POST',
      path: '/api/v1/share-cards/prepare',
      headers: { Authorization: 'Bearer ' + member.accessToken },
      body: {
        source: { kind: 'community_post', postId: portrait },
        locale: 'en-US',
        watermark: true,
        purpose: 'preview',
      },
    })
    expect(preview.status).toBe(200)
    const original = Buffer.from(preview.body.data.pngBase64, 'base64')
    await allClimates(screen)
    await expect(id('community-feed-list')).toBeVisible()
    await expect(id('community-feed-skeleton')).not.toBeVisible()
    await expect(id('community-feed-empty')).not.toBeVisible()
    const card = id('community-card-open-' + portrait)
    for (let i = 0; i < 2 && !(await card.isVisible()); i++)
      await id('community-feed-next').tap()
    await expect(card).toBeVisible()
    await tap('community-card-title-' + portrait)
    await expect(id('community-post-detail')).toBeVisible()
    await log.step('Cover both faces and review the edited preview')
    await tap(opener)
    await shownCard(app)
    await tap('share-card-hide-faces')
    const area = id('share-card-cover-area')
    await area.scrollIntoViewIfNeeded({ direction: 'down' })
    const corner = 'First corner placed. Choose the opposite corner.'
    for (const [left, top, status] of [
      [0.08, 0.125, corner],
      [0.485, 0.58, '1 cover placed.'],
      [0.515, 0.125, corner],
      [0.92, 0.58, '2 covers placed.'],
    ] as const) {
      const { x, y, width, height } = await area.boundingBox()
      await screen.tap(Math.round(x + width * left), Math.round(y + height * top))
      await expect(id('share-card-cover-status')).toHaveText(status)
    }
    await scrollDownTo(device, recurse, id('share-card-review-covers'))
    await expect(id('share-card-cover-status')).toHaveText('2 covers placed.')
    await id('share-card-review-covers').tap()
    await expect(id('share-card-edit-covers')).toBeVisible()
    await expect(id('share-card-share')).toBeEnabled()
    await expect(id('share-card-share-unavailable')).not.toBeVisible()
    saveScreenshot('community-covered-card', await screen.screenshot({ format: 'png' }))
    const edited = await share()
    await log.step(
      'Check both portrait regions and surrounding pixels in the received image'
    )
    await expectCoveredPortraits(original, edited)
  }
)
