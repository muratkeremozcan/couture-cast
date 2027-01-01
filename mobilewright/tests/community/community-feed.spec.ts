// Learning path Step 142: Community post specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-142-community-post-specs
import { allClimates, enterParts } from '../../screens/community'
import { fieldText } from '../../support/actions/text'
import { scrollDownTo } from '../../support/actions/scroll'
import { test, expect, log } from '../../support/merged-fixtures'

test(
  'a member browses climates, cancels a report and discards a draft',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/community-feed.yaml' },
      { type: 'evidence', description: 'community-report-keyboard' },
      { type: 'evidence', description: 'community-compose-keyboard' },
    ],
  },
  async ({
    screen,
    phone,
    device,
    platform,
    signIn,
    recurse,
    saveScreenshot,
    backend,
    member,
    beforeRemoval,
  }) => {
    const context = { screen, phone, platform, recurse }
    const id = (key: string) => screen.getByTestId(key)
    const first = id('community-card-open-seed-spotlight-1')
    const second = id('community-card-open-seed-spotlight-2')
    const onFirst = async () => {
      await expect(first).toBeVisible()
      await expect(id('community-post-detail')).not.toBeVisible()
    }
    beforeRemoval(async () => {
      const writes = await backend.withPrisma((db) =>
        Promise.all([
          db.communityPostReport.count({ where: { reporter_id: member.userId } }),
          db.lookbookPost.count({ where: { user_id: member.userId } }),
        ])
      )
      expect(
        writes,
        'Cancelling the report and discarding the draft sent neither'
      ).toEqual([0, 0])
    })
    await signIn()
    await log.step('Browse all climates by swipe and button')
    await allClimates(screen)
    await expect(id('community-card-image-loaded-seed-spotlight-1')).toBeVisible({
      timeout: 20000,
    })
    await expect(id('community-feed-empty')).not.toBeVisible()
    await expect(id('community-feed-error')).not.toBeVisible()
    await expect(id('community-feed-previous')).toBeDisabled()
    await first.swipe({ direction: 'left' })
    await expect(second).toBeVisible()
    await expect(first).not.toBeVisible()
    await expect(id('community-post-detail')).not.toBeVisible()
    await second.swipe({ direction: 'right' })
    await onFirst()
    const { width, height } = await device.screenSize()
    await screen.gesture({
      pointers: [
        [
          { x: Math.round(width * 0.5), y: Math.round(height * 0.6) },
          { x: Math.round(width * 0.57), y: Math.round(height * 0.6), time: 400 },
        ],
      ],
    })
    await onFirst()
    await id('community-feed-next').tap()
    await expect(second).toBeVisible()
    await id('community-feed-previous').tap()
    await onFirst()
    await log.step('Cancel a multiline report with the keyboard open')
    await id('community-spotlight-entry').tap()
    const back = id('community-spotlight-back')
    await expect(back).toBeVisible()
    await scrollDownTo(device, recurse, id('community-card-title-seed-spotlight-1'))
    await id('community-post-card-seed-spotlight-1')
      .getByTestId('community-card-actions')
      .tap()
    await expect(id('community-card-withdraw-seed-spotlight-1')).not.toBeVisible()
    await id('community-card-report-seed-spotlight-1').tap()
    await expect(id('submit-report-button')).toBeVisible()
    await scrollDownTo(device, recurse, id('report-details-input'))
    await enterParts(
      context,
      'report-details-input',
      ['Keyboard check', '\nsecond line', '\nthird line'],
      'report-details-count'
    )
    await expect(id('report-reason-spam')).not.toBeVisible()
    saveScreenshot(
      'community-report-keyboard',
      await screen.screenshot({ format: 'png' })
    )
    await id('cancel-report-button').tap()
    await expect(id('report-details-input')).not.toBeVisible()
    await back.scrollIntoViewIfNeeded({ direction: 'down' })
    await back.tap()
    await onFirst()
    await log.step(
      'Inspect the photo while editing its description and discard the draft'
    )
    await id('community-new-post-button').tap()
    const sheet = id('community-post-sheet-content')
    await expect(sheet).toBeVisible()
    await expect(screen.getByText('Share your look')).toBeVisible()
    const photo = id('community-pick-image-button')
    const alt = id('community-alt-text-input')
    await expect(photo).toBeVisible()
    await expect(alt).toBeVisible()
    await expect(id('community-confirm-alt-text')).toBeVisible()
    await enterParts(
      context,
      'community-caption-input',
      ['Keyboard', ' check'],
      'community-caption-count'
    )
    await expect(id('community-caption-in-view')).toBeVisible()
    saveScreenshot(
      'community-compose-keyboard',
      await screen.screenshot({ format: 'png' })
    )
    // This draft has no photo. Touch the disabled button where the member sees it.
    // A button hidden under the keyboard would send this touch to a key.
    const publish = id('community-publish-button')
    await expect(publish).toBeDisabled()
    const box = await publish.boundingBox()
    if (platform === 'android') {
      const top = await phone.keyboardTop()
      expect(top).toBeDefined()
      expect(box.y + box.height).toBeLessThanOrEqual(top!)
    }
    await screen.tap(
      Math.round(box.x + box.width / 2),
      Math.round(box.y + box.height / 2)
    )
    await expect(id('community-caption-count')).toHaveText('14 of 280 characters')
    await alt.tap()
    await expect(alt).toBeFocused()
    await id('community-photo-in-view').scrollIntoViewIfNeeded({ direction: 'down' })
    await expect(photo).toBeVisible()
    await device.driver.typeText('A')
    await alt.scrollIntoViewIfNeeded({ direction: 'up' })
    await recurse(
      () => fieldText(alt, platform!),
      (value) => value === 'A',
      { error: 'The description lost focus when the photo scrolled into view' }
    )
    const [dialog] = await Promise.all([
      screen.waitForEvent('dialog'),
      id('community-post-sheet-close').tap(),
    ])
    await expect(screen.getByText('Discard this post?')).toBeVisible()
    await dialog.tap('Discard')
    await expect(sheet).not.toBeVisible()
    await expect(id('community-screen')).toBeVisible()
  }
)
