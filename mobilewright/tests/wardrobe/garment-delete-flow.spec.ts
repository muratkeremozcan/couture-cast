// Learning path Step 140: Closet and onboarding specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-140-closet-and-onboarding-specs
import {
  garmentListResponseSchema,
  type GarmentItemContract,
} from '@couture/api-client/contracts/http'
import { seedGarmentDeleteTarget } from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

/** The app sends the delete when the five seconds for Undo are over. */
const UNDO_CLOSES_MS = 20_000

test(
  'a deleted dress comes back with Undo, and a second delete removes it',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-delete-flow.yaml' },
      { type: 'evidence', description: 'garment-delete-flow' },
    ],
  },
  async ({ screen, backend, member, signIn, apiRequest, recurse, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    // A dress is in no other seed, so the capsule and the outfit never hold it.
    const dress = await backend.withPrisma((prisma) =>
      seedGarmentDeleteTarget(prisma, member.userId)
    )
    const retention = () =>
      backend.withPrisma(async (prisma) => {
        const row = await prisma.garmentItem.findUniqueOrThrow({
          where: { id: dress },
          select: { retention_status: true },
        })
        return row.retention_status as string
      })
    /** The ids of the garments the API gives this member. */
    const listed = async () => {
      const { status, body } = await apiRequest<{ data: GarmentItemContract[] }>({
        method: 'GET',
        path: '/api/v1/wardrobe/garments',
        headers: { Authorization: `Bearer ${member.accessToken}` },
      }).validateSchema(garmentListResponseSchema)
      expect(status).toBe(200)
      return body.data.map((garment) => garment.id)
    }
    const card = id(`garment-card-${dress}`)
    const undo = id('status-bar-action-undo')
    const deleteDress = async () => {
      const open = id(`garment-open-${dress}`)
      await expect(open).toHaveCount(1)
      await open.scrollIntoViewIfNeeded({ maxSwipes: 8 })
      await expect(open).toHaveText(/\bdress\b/i)
      await open.tap()
      await expect(id('garment-detail-category')).toHaveText('Dress')
      await id('garment-delete').scrollIntoViewIfNeeded({ maxSwipes: 6 })
      await id('garment-delete').tap()
    }
    expect(await retention()).toBe('active')
    expect(await listed()).toContain(dress)
    await signIn()
    await openTab(screen, 'wardrobe')

    await log.step('Delete the dress and take it back with Undo')
    await deleteDress()
    await undo.tap()
    await expect(screen.getByText('Undone', { exact: true })).toBeVisible()
    await expect(card).toBeVisible()
    expect(await retention()).toBe('active')
    expect(await listed()).toContain(dress)

    await log.step('Delete it again and let the Undo window close')
    await deleteDress()
    await expect(undo).toBeVisible()
    await expect(id('closet-category-filters')).toBeVisible()
    await expect(card).toHaveCount(0)
    await expect(undo).not.toBeVisible({ timeout: UNDO_CLOSES_MS })

    await log.step('Wait until the server no longer has the dress')
    await recurse(listed, (ids) => !ids.includes(dress), {
      timeout: 30_000,
      interval: 500,
      error: 'garment_delete_not_committed: the API still lists the dress',
    })
    expect(await retention()).not.toBe('active')
    expect(await listed()).toContain(member.garments.shoes)
    await expect(id(`garment-card-${member.garments.shoes}`)).toHaveCount(1)
    await expect(card).toHaveCount(0)
    saveScreenshot('garment-delete-flow', await screen.screenshot({ format: 'png' }))
  }
)
