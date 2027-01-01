// Learning path Step 141: Capsule and closet styling specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-141-capsule-and-closet-styling-specs
import { savedLookCompositionSlotInputSchema } from '@couture/api-client/contracts/http'
import { expectInCloset } from '../../screens/closet'
import { openStyleCloset } from '../../screens/style-closet'
import { openTab } from '../../support/actions/navigation'
import { scrollAboveKeyboard, scrollDownTo } from '../../support/actions/scroll'
import { fieldText, fillFocused } from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'
import { drawPicture } from '../../support/os/picture.mjs'
import { pickPhoto } from '../../support/os/system-screens'

const requestText = 'dinner in 5 days, no heels, include catalog examples'

/** How long the app may take to cut the photo out, as in the garment capture flow. */
const CUTOUT_MS = 30_000

test(
  'a member saves and opens a styled look containing their new top',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/style-my-closet.yaml' },
      { type: 'evidence', description: 'style-my-closet-saved-detail' },
    ],
  },
  async ({
    screen,
    device,
    platform,
    phone,
    member,
    backend,
    own,
    signIn,
    recurse,
    saveScreenshot,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const readNewGarments = () =>
      backend.withPrisma((prisma) =>
        prisma.garmentItem.findMany({
          where: {
            user_id: member.userId,
            id: { notIn: Object.values(member.garments) },
          },
          select: { id: true, category: true, upload_status: true },
        })
      )
    const readLooks = () =>
      backend.withPrisma((prisma) =>
        prisma.savedLook.findMany({
          where: { user_id: member.userId, deleted_at: null },
          select: { composition: true },
        })
      )

    await log.step('Capture and tag the only eligible top in the member closet')
    // Leave the capture as the only eligible top and the shoe slot for a catalog example.
    await backend.withPrisma((prisma) =>
      prisma.garmentItem.updateMany({
        where: {
          user_id: member.userId,
          id: { in: [member.garments.top, member.garments.shoes] },
        },
        data: { retention_status: 'deletion_pending' },
      })
    )
    expect(await readNewGarments()).toEqual([])
    const photo = await phone.addPhoto(await drawPicture())
    await signIn()
    await openTab(screen, 'wardrobe')
    await id('garment-capture-open').tap()
    const library = id('garment-source-library')
    await expect(library).toBeVisible()
    await pickPhoto({ screen, phone }, photo, () => library.tap())
    await expect(id('garment-crop-preview')).toBeVisible({ timeout: CUTOUT_MS })
    // On a small iPhone the button ends below the scrolling part, and the element tree still
    // calls it visible. On a taller phone there is nothing to scroll.
    await screen.swipe('up')
    const confirm = id('garment-confirm-image')
    await expect(confirm).toBeEnabled()
    await confirm.tap()
    await expect(id('garment-capture-complete')).toBeVisible()
    const garments = await readNewGarments()
    for (const garment of garments) own({ kind: 'garment', id: garment.id })
    expect(garments).toHaveLength(1)
    const top = garments[0]!.id

    await id('garment-capture-done').tap()
    const tags = id('garment-tagging-modal')
    await expect(tags).toBeVisible()
    const category = id('garment-tag-category-top')
    await category.tap()
    await expect(category).toBeChecked()
    const mild = id('garment-tag-comfort-mild')
    await mild.scrollIntoViewIfNeeded()
    await mild.tap()
    await expect(mild).toBeChecked()
    const saveTags = id('garment-tagging-save')
    await saveTags.scrollIntoViewIfNeeded()
    await expect(saveTags).toBeEnabled()
    await saveTags.tap()
    await expect(tags).not.toBeVisible()
    expect(await readNewGarments()).toEqual([
      { id: top, category: 'top', upload_status: 'ready' },
    ])
    await expectInCloset(screen, top)

    await log.step('Request a look in plain language and save a recommendation')
    await openStyleCloset(screen)
    const input = id('style-closet-text')
    const results = id('style-closet-results-title')
    await expect(input).toBeVisible()
    await fillFocused(input, requestText)
    await recurse(
      () => fieldText(input, platform!),
      (value) => value === requestText,
      {
        error: 'The styling request did not match the text entered',
      }
    )
    await expect(results).not.toBeVisible()
    const submit = id('style-closet-submit')
    await scrollAboveKeyboard(
      { screen, recurse, platform: platform!, phone },
      id('edge-to-edge-modal-keyboard-view'),
      submit,
      input
    )
    await submit.tap()
    await expect(results).toBeVisible()
    // Cards share IDs and their headings can scroll out of the native tree. Start at Look 1
    // and use short swipes. The saved receipt identifies the exact garment.
    const look = id('style-closet-look').first()
    const firstHeading = look.getByText('Look 1', { exact: true })
    await scrollDownTo(device, recurse, firstHeading)
    await expect(firstHeading).toBeVisible()
    const ownedTop = look.getByTestId('style-closet-role-top')
    await scrollDownTo(device, recurse, ownedTop)
    await expect(ownedTop).toHaveText('Yours')
    const save = look.getByTestId('style-closet-save')
    await scrollDownTo(device, recurse, save)
    expect(await readLooks()).toEqual([])
    await save.tap()

    await log.step('Open View and verify the saved source and exact top')
    const view = id('status-bar-action-view')
    await expect(view).toBeVisible()
    await view.tap()
    const detail = id('saved-look-detail')
    await expect(detail).toBeVisible()
    await expect(detail.getByText(/ · Style my closet$/)).toBeVisible()
    const looks = await readLooks()
    expect(looks).toHaveLength(1)
    const composition = savedLookCompositionSlotInputSchema
      .array()
      .parse(looks[0]!.composition)
    const slot = composition.find((piece) => piece.category === 'top')
    expect(slot, 'The saved top is the garment this test captured').toMatchObject({
      kind: 'garment',
      itemId: top,
    })
    await expect(
      id(`saved-look-slot-${slot!.slotIndex}`).getByText('top · Yours', { exact: true })
    ).toBeVisible()
    saveScreenshot(
      'style-my-closet-saved-detail',
      await screen.screenshot({ format: 'png' })
    )

    await log.step('The catalog example fits inside the detail content')
    const example = composition.find((piece) => piece.category === 'shoes')
    expect(example).toMatchObject({ kind: 'catalog' })
    const chip = id(`saved-look-slot-${example!.slotIndex}`)
    const heading = detail.getByText('Pieces in this look', { exact: true })
    await expect(chip).toBeVisible()
    await expect(heading).toBeVisible()
    const [slotBox, headingBox, bodyBox] = await Promise.all([
      chip.boundingBox(),
      heading.boundingBox(),
      id('saved-look-detail-body').boundingBox(),
    ])
    const rightInset = headingBox.x - bodyBox.x
    expect(rightInset, 'The detail body has horizontal padding').toBeGreaterThan(0)
    expect(
      slotBox.x + slotBox.width,
      'The example chip fits inside the right margin'
    ).toBeLessThanOrEqual(bodyBox.x + bodyBox.width - rightInset)
  }
)
