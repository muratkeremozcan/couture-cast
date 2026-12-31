// Learning path Step 140: Closet and onboarding specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-140-closet-and-onboarding-specs
import { openTab, relaunchToHome } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'
import { drawPicture } from '../../support/os/picture.mjs'
import { pickPhoto } from '../../support/os/system-screens'

/** The app cuts the garment out on the phone itself before it shows the preview. */
const CUTOUT_MS = 30_000
/** The wardrobe worker reads the photo and suggests its tags. */
const TAGGING_MS = 30_000

test(
  'a member corrects the suggested tags of a new garment, and they survive a restart',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-smart-tagging-flow.yaml' },
      { type: 'evidence', description: 'garment-smart-tagging-flow' },
    ],
  },
  async ({
    screen,
    device,
    bundleId,
    backend,
    member,
    signIn,
    phone,
    recurse,
    saveScreenshot,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const added = () =>
      backend.withPrisma((prisma) =>
        prisma.garmentItem.findMany({
          where: {
            user_id: member.userId,
            id: { notIn: Object.values(member.garments) },
          },
          select: {
            id: true,
            category: true,
            subtype: true,
            comfort_range: true,
            upload_status: true,
          },
        })
      )
    const photo = await phone.addPhoto(await drawPicture())
    await signIn()
    await openTab(screen, 'wardrobe')

    await log.step('Save a photo from the library and leave the tags for later')
    await id('garment-capture-open').tap()
    await pickPhoto({ screen, phone }, photo, () => id('garment-source-library').tap())
    await expect(id('garment-crop-preview')).toBeVisible({ timeout: CUTOUT_MS })
    // On a small phone the button ends below the scrolling part.
    await screen.swipe('up')
    await expect(id('garment-confirm-image')).toBeEnabled()
    expect(await added()).toEqual([])
    await id('garment-confirm-image').tap()
    await expect(id('garment-capture-complete')).toBeVisible()
    await id('garment-capture-done').tap()
    const modal = id('garment-tagging-modal')
    await expect(modal).toBeVisible({ timeout: TAGGING_MS })
    await id('garment-tagging-close').tap()
    await expect(modal).not.toBeVisible()

    await log.step('Open the tag question again from the closet')
    const rows = await recurse(
      added,
      (found) => found[0]?.upload_status === 'awaiting_tags',
      {
        timeout: TAGGING_MS,
        interval: 500,
        error: 'garment_tagging_not_done: the new garment does not wait for tags',
      }
    )
    expect(rows).toHaveLength(1)
    const garment = rows[0]!.id
    const card = id(`garment-card-${garment}`)
    const open = id(`garment-open-${garment}`)
    const needsTags = card.getByTestId('garment-status-awaiting_tags')
    await expect(card).toHaveCount(1)
    await card.scrollIntoViewIfNeeded({ maxSwipes: 8 })
    await expect(needsTags).toBeVisible({ timeout: TAGGING_MS })
    // The badge is at the bottom of its card.
    await needsTags.scrollIntoViewIfNeeded({ maxSwipes: 8 })
    await expect(open).toHaveCount(0)
    await needsTags.tap()
    await expect(modal).toBeVisible()

    await log.step('Change the suggested Top and Mild to Bottom, no type and Warm')
    const choose = async (testId: string) => {
      const chip = id(testId)
      await chip.scrollIntoViewIfNeeded({ maxSwipes: 6 })
      await chip.tap()
      await expect(chip).toBeChecked()
    }
    await expect(id('garment-tag-category-top')).toBeChecked()
    const comfort = id('garment-tag-comfort-mild')
    await comfort.scrollIntoViewIfNeeded({ maxSwipes: 6 })
    await expect(comfort).toBeChecked()
    await id('garment-tag-category-top').scrollIntoViewIfNeeded({
      direction: 'down',
      maxSwipes: 6,
    })
    await choose('garment-tag-category-bottom')
    await choose('garment-tagging-subtype-none')
    await choose('garment-tag-comfort-warm')
    await expect(id('garment-tagging-save')).toBeEnabled()
    await id('garment-tagging-save').tap()
    await expect(modal).not.toBeVisible()
    await expect(open).toHaveCount(1)
    const saved = [
      {
        id: garment,
        category: 'bottom' as const,
        subtype: null,
        comfort_range: 'warm' as const,
        upload_status: 'ready' as const,
      },
    ]
    expect(await added()).toEqual(saved)

    await log.step('Restart the app and find this garment again')
    await relaunchToHome(screen, device, bundleId!)
    await openTab(screen, 'wardrobe')
    await expect(open).toHaveCount(1)
    await open.scrollIntoViewIfNeeded({ maxSwipes: 8 })
    await open.tap()
    await expect(id('garment-detail-category')).toHaveText('Bottom')
    saveScreenshot(
      'garment-smart-tagging-flow',
      await screen.screenshot({ format: 'png' })
    )
    expect(await added()).toEqual(saved)
  }
)
