// Learning path Step 130: Native tests with Mobilewright.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-130-native-tests-with-mobilewright
import { changeMaterial, openShoes, type Material } from '../../screens/garment-detail'
import { openTab, relaunchToHome } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'a garment tag edit survives a relaunch',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-detail-tag-edit-flow.yaml' },
      { type: 'evidence', description: 'garment-detail-tag-edit-saved' },
      { type: 'evidence', description: 'garment-detail-tag-edit-flow' },
    ],
  },
  async ({
    screen,
    device,
    bundleId,
    backend,
    member,
    signIn,
    saveScreenshot,
    beforeRemoval,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const { shoes } = member.garments
    const savedShoes = () =>
      backend.withPrisma((prisma) =>
        prisma.garmentItem.findMany({
          where: { user_id: member.userId, category: 'shoes' },
          select: { id: true, material: true, upload_status: true },
        })
      )
    const shoesOf = (material: Material) => [
      { id: shoes, material, upload_status: 'ready' as const },
    ]
    expect(await savedShoes()).toEqual(shoesOf('cotton'))
    await signIn()
    await relaunchToHome(screen, device, bundleId!)
    // Closet opens from Profile first and from Home after the second relaunch.
    await openTab(screen, 'settings')

    await log.step('Change the shoes from Cotton to Wool')
    await openShoes(screen, shoes, 'cotton')
    await changeMaterial(screen, 'wool')
    await expect(id('garment-detail-material')).toHaveText('Wool')
    saveScreenshot(
      'garment-detail-tag-edit-saved',
      await screen.screenshot({ format: 'png' })
    )
    expect(await savedShoes()).toEqual(shoesOf('wool'))

    await log.step('Relaunch, find Wool again and put Cotton back')
    await relaunchToHome(screen, device, bundleId!)
    await openShoes(screen, shoes, 'wool')
    await changeMaterial(screen, 'cotton')
    await expect(id('garment-detail-material')).toHaveText('Cotton')
    await id('app-top-bar-back').tap()
    await expect(id('wardrobe-screen')).toBeVisible()
    saveScreenshot(
      'garment-detail-tag-edit-flow',
      await screen.screenshot({ format: 'png' })
    )
    // Read after the app has closed, so a late save cannot follow the check.
    beforeRemoval(async () => {
      expect(await savedShoes()).toEqual(shoesOf('cotton'))
    })
    expect(await savedShoes()).toEqual(shoesOf('cotton'))
  }
)
