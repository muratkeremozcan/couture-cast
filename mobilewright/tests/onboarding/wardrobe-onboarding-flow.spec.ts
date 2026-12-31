// Learning path Step 140: Closet and onboarding specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-140-closet-and-onboarding-specs
import { openClosetMenu } from '../../screens/closet'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'
import { answerPermission } from '../../support/os/system-screens'

test(
  'a member sets up the closet with camera and photo access',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/wardrobe-onboarding-flow.yaml' },
      { type: 'evidence', description: 'wardrobe-onboarding-flow' },
    ],
  },
  async ({ screen, platform, backend, member, signIn, phone, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const setup = () =>
      backend.withPrisma((prisma) =>
        prisma.wardrobeOnboardingState.findUnique({
          where: { user_id: member.userId },
          select: { status: true, current_step: true, used_starter_wardrobe: true },
        })
      )
    const height = () =>
      backend.withPrisma(async (prisma) => {
        const row = await prisma.silhouetteProfile.findUnique({
          where: { user_id: member.userId },
          select: { height_slider: true },
        })
        return row?.height_slider ?? null
      })
    expect(await setup()).toBeNull()
    await signIn()
    await openTab(screen, 'wardrobe')
    await openClosetMenu(screen)
    await expect(id('closet-more-setup')).toHaveText('Closet setup')
    await id('closet-more-setup').tap()

    await log.step('Allow the camera and the photos')
    await expect(id('onboarding-permission-step')).toBeVisible()
    const context = { screen, phone }
    await answerPermission(context, /pictures|camera/i, 'allow', () =>
      id('onboarding-request-permission').tap()
    )
    // Android 13 and later ask no photo question: the system picker needs no permission.
    if (platform === 'ios')
      await answerPermission(context, /photo/i, 'allow', () => Promise.resolve())
    await expect(id('onboarding-capture-step')).toBeVisible()
    // The step shows after a refusal too, so the phone says whether the camera was allowed.
    if (platform === 'android')
      expect(await phone.hasPermission('android.permission.CAMERA')).toBe(true)

    await log.step('Start with the starter wardrobe and make the figure taller')
    await id('onboarding-use-starter').tap()
    await expect(id('onboarding-silhouette-step')).toBeVisible()
    await expect(id('silhouette-editor')).toBeVisible()
    const taller = id('silhouette-height-increment')
    await expect(id('silhouette-height-value')).toHaveText('50')
    for (const value of ['55', '60']) {
      await expect(taller).toBeEnabled()
      await taller.tap()
      await expect(id('silhouette-height-value')).toHaveText(value)
    }
    await expect(taller).toBeEnabled()

    await log.step('Finish the setup and find it marked done')
    await id('onboarding-finish').scrollIntoViewIfNeeded({ maxSwipes: 6 })
    await id('onboarding-finish').tap()
    await expect(id('onboarding-complete-step')).toBeVisible()
    await id('onboarding-done').tap()
    await expect(id('wardrobe-screen')).toBeVisible()
    await openClosetMenu(screen)
    await expect(id('closet-more-setup')).toHaveText('Closet setup: done')
    saveScreenshot('wardrobe-onboarding-flow', await screen.screenshot({ format: 'png' }))
    await id('closet-more-close').tap()
    await expect(id('closet-more-setup')).not.toBeVisible()
    expect(await setup()).toEqual({
      status: 'completed',
      current_step: 'complete',
      used_starter_wardrobe: true,
    })
    expect(await height()).toBe(60)
  }
)
