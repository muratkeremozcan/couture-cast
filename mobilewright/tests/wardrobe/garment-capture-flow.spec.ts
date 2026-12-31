// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import type { Screen } from '@mobilewright/core'
import {
  garmentListResponseSchema,
  type GarmentItemContract,
} from '@couture/api-client/contracts/http'
import { CLOSET_IMPORT_KEY_PREFIX } from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import type { Backend } from '../../fixtures/backend'
import type { Member } from '../../fixtures/member'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'
import {
  comparePortraitCutout,
  drawPicture,
  SAME_PICTURE,
} from '../../support/os/picture.mjs'
import { pickPhoto } from '../../support/os/system-screens'

/**
 * The app cuts the garment out on the phone itself, and shows the preview when that is done. It takes 2
 * seconds on a fast emulator and 7 on one that is four times slower. On a busy CI runner it has taken
 * over 15, before the app did it with less work.
 */
const CUTOUT_MS = 30_000

/** The member's garments that this test added. The seeded ones are left out. */
const addedGarments = (backend: Backend, member: Member) =>
  backend.withPrisma((prisma) =>
    prisma.garmentItem.findMany({
      where: { user_id: member.userId, id: { notIn: Object.values(member.garments) } },
      select: {
        id: true,
        upload_idempotency_key: true,
        has_cropping: true,
        has_bg_cleanup: true,
        mime_type: true,
        width_px: true,
        height_px: true,
        committed_at: true,
      },
    })
  )

/** The closet shows the card of this garment. */
async function expectInCloset(screen: Screen, garmentId: string | undefined) {
  const card = screen.getByTestId(`garment-card-${garmentId}`)
  await card.scrollIntoViewIfNeeded({ maxSwipes: 8 })
  await expect(card).toBeVisible()
}

/** Opens the capture sheet and the review of the pieces to import. */
async function openImportReview(screen: Screen) {
  const id = (name: string) => screen.getByTestId(name)
  await id('garment-capture-open').tap()
  await id('closet-import-entry').tap()
  await expect(id('closet-import-row-0')).toBeVisible()
}

test(
  'a photo from the library becomes a garment without its background',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-capture-flow.yaml' },
      { type: 'evidence', description: 'garment-capture-flow' },
    ],
  },
  async ({
    screen,
    backend,
    member,
    signIn,
    phone,
    apiRequest,
    request,
    recurse,
    saveScreenshot,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const photo = await phone.addPhoto(await drawPicture())
    await signIn()

    await log.step('Pick the known picture in the system photo picker')
    await openTab(screen, 'wardrobe')
    await id('garment-capture-open').tap()
    await expect(id('garment-source-camera')).toBeVisible()
    await expect(id('garment-source-library')).toBeVisible()
    await expect(id('garment-crop-preview')).not.toBeVisible()
    await pickPhoto({ screen, phone }, photo, () => id('garment-source-library').tap())

    await log.step('Crop it to a portrait with its background removed, and save it')
    const preview = id('garment-crop-preview')
    await expect(preview).toBeVisible({ timeout: CUTOUT_MS })
    await expect(id('garment-aspect-square')).toBeVisible()
    const square = await preview.boundingBox()
    await id('garment-aspect-portrait').tap()
    await recurse(
      () => preview.boundingBox({ timeout: CUTOUT_MS }),
      ({ width, height }) => height / width > square.height / square.width,
      { timeout: CUTOUT_MS, interval: 250, error: 'The preview did not become taller' }
    )
    await expect(id('garment-cleanup-switch')).toBeChecked()
    // On a small iPhone the button ends below the scrolling part, and the element tree still calls it
    // visible. On a taller phone there is nothing to scroll.
    await screen.swipe('up')
    await expect(id('garment-confirm-image')).toBeEnabled()
    expect(await addedGarments(backend, member)).toEqual([])
    await id('garment-confirm-image').tap()
    await expect(id('garment-capture-complete')).toBeVisible()
    await id('garment-capture-done').tap()

    await log.step('Close the tag question that follows, and find the closet again')
    await expect(id('garment-tagging-modal')).toBeVisible()
    await id('garment-tagging-close').tap()
    await expect(id('garment-tagging-modal')).not.toBeVisible()
    await expect(id('wardrobe-garment-list')).toBeVisible()
    saveScreenshot('garment-capture-flow', await screen.screenshot({ format: 'png' }))

    await log.step('The saved image is the known picture')
    const [captured, ...others] = await addedGarments(backend, member)
    expect(others).toEqual([])
    expect(captured?.has_cropping, 'saved as cropped').toBe(true)
    expect(captured?.has_bg_cleanup, 'saved without its background').toBe(true)
    expect(
      `${captured?.mime_type} ${captured?.width_px}x${captured?.height_px}`,
      'the saved image'
    ).toBe('image/png 768x1024')
    expect(captured?.committed_at).not.toBeNull()
    // The closet already listed the seeded garments, so the new one is looked up by its id.
    await expectInCloset(screen, captured?.id)
    const { status, body } = await apiRequest<{ data: GarmentItemContract[] }>({
      method: 'GET',
      path: '/api/v1/wardrobe/garments',
      headers: { Authorization: `Bearer ${member.accessToken}` },
    }).validateSchema(garmentListResponseSchema)
    expect(status).toBe(200)
    const url = body.data.find((garment) => garment.id === captured?.id)?.imageAccess?.url
    // playwright-utils deviation: `apiRequest` reads JSON or text, and this answer is an image.
    const image = await request.get(url ?? '')
    expect(image.status(), 'the saved image can be read').toBe(200)
    expect(await comparePortraitCutout(await image.body())).toBe(SAME_PICTURE)
  }
)

test(
  'a member leaves one imported piece out and saves the other three',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-capture-flow.yaml' },
      { type: 'evidence', description: 'closet-import-match' },
    ],
  },
  async ({ screen, backend, member, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const imported = async () =>
      (await addedGarments(backend, member)).filter((row) =>
        row.upload_idempotency_key?.startsWith(CLOSET_IMPORT_KEY_PREFIX)
      )
    await signIn()
    await openTab(screen, 'wardrobe')

    await log.step('Leave the second piece out and save the other three')
    await openImportReview(screen)
    await expect(id('closet-import-match-0')).not.toBeVisible()
    await id('closet-import-remove-1').scrollIntoViewIfNeeded({ maxSwipes: 6 })
    await expect(id('closet-import-row-1')).toBeVisible()
    await id('closet-import-remove-1').tap()
    await expect(id('closet-import-row-1')).not.toBeVisible()
    await id('closet-import-save').scrollIntoViewIfNeeded({ maxSwipes: 8 })
    await expect(id('closet-import-save')).toHaveText('Add 3 pieces')
    expect(await imported()).toEqual([])
    await id('closet-import-save').tap()
    await expect(id('closet-import-review')).not.toBeVisible({ timeout: 30_000 })
    await expect(id('wardrobe-garment-list')).toBeVisible()
    const pieces = await imported()
    expect(pieces).toHaveLength(3)
    await expectInCloset(screen, pieces[0]?.id)

    await id('garment-capture-open').scrollIntoViewIfNeeded({
      direction: 'down',
      maxSwipes: 8,
    })
    await log.step(
      'Import again: the first piece is a possible match, and Cancel adds none'
    )
    await openImportReview(screen)
    await expect(id('closet-import-match-0')).toBeVisible()
    saveScreenshot('closet-import-match', await screen.screenshot({ format: 'png' }))
    await id('closet-import-cancel').scrollIntoViewIfNeeded({ maxSwipes: 8 })
    await id('closet-import-cancel').tap()
    await expect(id('closet-import-review')).not.toBeVisible()
    await expect(id('wardrobe-garment-list')).toBeVisible()
    expect((await imported()).map((row) => row.id).toSorted()).toEqual(
      pieces.map((row) => row.id).toSorted()
    )
  }
)
