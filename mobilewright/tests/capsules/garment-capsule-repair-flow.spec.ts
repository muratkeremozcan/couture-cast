// Learning path Step 141: Capsule and closet styling specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-141-capsule-and-closet-styling-specs
import { openCapsules } from '../../screens/capsules'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'a member replaces an unavailable garment and favorites the repaired capsule',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-capsule-repair-flow.yaml' },
      { type: 'evidence', description: 'capsule-repair-message' },
    ],
  },
  async ({ screen, member, backend, signIn, recurse, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const capsuleId = member.capsuleId
    const read = () =>
      backend.withPrisma((prisma) =>
        prisma.outfitCapsule.findUniqueOrThrow({
          where: { id_user_id: { id: capsuleId, user_id: member.userId } },
          select: {
            is_favorite: true,
            garment_joins: {
              orderBy: { garment_order: 'asc' },
              select: { garment_id: true },
            },
          },
        })
      )
    const seeded = await read()
    expect(seeded.garment_joins).toHaveLength(2)
    const [unavailable, retained] = seeded.garment_joins.map((row) => row.garment_id)
    const replacement = Object.values(member.garments).find(
      (garment) => garment !== unavailable && garment !== retained
    )!
    await backend.withPrisma((prisma) =>
      prisma.garmentItem.update({
        where: { id_user_id: { id: unavailable!, user_id: member.userId } },
        data: { retention_status: 'deletion_pending' },
      })
    )

    await signIn()
    await openCapsules(screen)
    const card = id(`capsule-card-${capsuleId}`)
    const unavailableCount = id(`capsule-unavailable-count-${capsuleId}`)

    await log.step('Open the seeded capsule and read the repair guidance')
    await unavailableCount.scrollIntoViewIfNeeded()
    await expect(unavailableCount).toHaveText('1 unavailable garment')
    const edit = id(`edit-capsule-button-${capsuleId}`)
    await edit.scrollIntoViewIfNeeded()
    await edit.tap()
    const repair = id('capsule-repair-banner')
    await expect(
      repair.getByText(
        '1 garment is no longer available and has been removed. Choose a replacement before saving.',
        { exact: true }
      )
    ).toBeVisible()
    saveScreenshot('capsule-repair-message', await screen.screenshot({ format: 'png' }))

    await log.step('Select a replacement and save the ready pair')
    const choice = id(`garment-checkbox-${replacement}`)
    await choice.scrollIntoViewIfNeeded()
    await expect(choice).not.toBeChecked()
    await choice.tap()
    await expect(choice).toBeChecked()
    const builder = id('mobile-capsule-builder-container')
    await expect(builder).toBeVisible()
    await id('save-capsule-button').tap()
    await expect(builder).not.toBeVisible()
    const ready = card.getByText('2 garments · Ready', { exact: true })
    await ready.scrollIntoViewIfNeeded()
    await expect(ready).toBeVisible()
    await expect(unavailableCount).not.toBeVisible()
    expect((await read()).garment_joins).toEqual([
      { garment_id: retained! },
      { garment_id: replacement },
    ])

    await log.step('Favorite the repaired capsule and return to Looks')
    const favorite = id(`favorite-button-${capsuleId}`)
    await favorite.scrollIntoViewIfNeeded()
    await expect(favorite).not.toBeSelected()
    await favorite.tap()
    await expect(favorite).toBeSelected()
    await recurse(read, (row) => row.is_favorite, {
      error: 'The favorite did not persist',
    })
    await id('app-top-bar-back').tap()
    await expect(id('looks-first-content')).toBeVisible()
  }
)
