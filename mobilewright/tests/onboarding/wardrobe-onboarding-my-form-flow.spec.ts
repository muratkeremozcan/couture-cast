// Learning path Step 140: Closet and onboarding specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-140-closet-and-onboarding-specs
import { readFileSync } from 'node:fs'
import { openClosetMenu } from '../../screens/closet'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'
import { pickPhoto } from '../../support/os/system-screens'

/** A picture that the app's own photo check accepts as a person. */
const PERSON = new URL(
  '../../../apps/mobile/assets/images/silhouette-my-form-fixture.png',
  import.meta.url
)
/** The upload, and the worker that checks the photo. */
const PHOTO_CHECK_MS = 30_000

test(
  'a member adds a My Form photo from the library and removes it',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/wardrobe-onboarding-my-form-flow.yaml' },
      { type: 'evidence', description: 'wardrobe-onboarding-my-form-ready' },
      { type: 'evidence', description: 'wardrobe-onboarding-my-form-flow' },
    ],
  },
  async ({ screen, backend, member, signIn, phone, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const profile = () =>
      backend.withPrisma(async (prisma) => {
        const row = await prisma.silhouetteProfile.findUnique({
          where: { user_id: member.userId },
          select: {
            mode: true,
            height_slider: true,
            build_slider: true,
            my_form_object_path: true,
          },
        })
        return row && { ...row, my_form_object_path: row.my_form_object_path !== null }
      })
    const photo = await phone.addPhoto(readFileSync(PERSON))
    await signIn()
    await openTab(screen, 'wardrobe')
    await openClosetMenu(screen)
    await id('closet-more-silhouette').tap()
    await expect(id('wardrobe-silhouette-screen')).toBeVisible()
    await expect(id('silhouette-editor')).toBeVisible()

    await log.step('The sliders change the figure')
    await expect(id('silhouette-sliders')).toBeVisible()
    await expect(id('silhouette-height-value')).toHaveText('50')
    await id('silhouette-height-increment').tap()
    await expect(id('silhouette-height-value')).toHaveText('55')
    await expect(id('silhouette-height-increment')).toBeEnabled()
    await expect(id('silhouette-build-value')).toHaveText('50')
    await id('silhouette-build-decrement').tap()
    await expect(id('silhouette-build-value')).toHaveText('45')
    await expect(id('silhouette-build-decrement')).toBeEnabled()

    await log.step('Choose a photo in the system picker, after the guidance')
    await id('silhouette-tab-my-form').tap()
    await expect(id('silhouette-my-form')).toBeVisible()
    await expect(id('silhouette-sliders')).toHaveCount(0)
    const library = id('silhouette-my-form-library')
    await expect(library).toBeDisabled()
    await id('silhouette-my-form-confirm').tap()
    await expect(id('silhouette-my-form-confirm')).toBeChecked()
    await expect(library).toBeEnabled()
    await expect(id('silhouette-my-form-ready')).toHaveCount(0)
    await pickPhoto({ screen, phone }, photo, () => library.tap())
    const ready = id('silhouette-my-form-ready')
    await expect(ready).toBeVisible({ timeout: PHOTO_CHECK_MS })
    await id('silhouette-my-form-remove').scrollIntoViewIfNeeded({ maxSwipes: 6 })
    await expect(id('silhouette-my-form-image')).toBeVisible()
    saveScreenshot(
      'wardrobe-onboarding-my-form-ready',
      await screen.screenshot({ format: 'png' })
    )
    expect(await profile()).toEqual({
      mode: 'my_form',
      height_slider: 55,
      build_slider: 45,
      my_form_object_path: true,
    })

    await log.step('Remove the photo and get the sliders back')
    await id('silhouette-my-form-remove').tap()
    await expect(ready).toHaveCount(0)
    await expect(id('silhouette-sliders')).toBeVisible()
    await expect(id('silhouette-height-value')).toHaveText('55')
    await expect(id('silhouette-build-value')).toHaveText('45')
    saveScreenshot(
      'wardrobe-onboarding-my-form-flow',
      await screen.screenshot({ format: 'png' })
    )
    expect(await profile()).toEqual({
      mode: 'default_mannequin',
      height_slider: 55,
      build_slider: 45,
      my_form_object_path: false,
    })
  }
)
