// Learning path Step 143: Spotlight, sponsor and shopping specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-143-spotlight-sponsor-and-shopping-specs
import {
  closeSpotlightDetail,
  loadMoreSpotlight,
  openSpotlight,
  openSpotlightDetail,
  scrollToSpotlightElement,
} from '../../screens/spotlight'
import { isAbove } from '../../support/actions/position'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'City Spotlight ranks looks near the member, opens detail in rank order, and pages to the final look',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/community-spotlight.yaml' },
      { type: 'evidence', description: 'community-spotlight-populated' },
    ],
  },
  async ({
    screen,
    device,
    recurse,
    signIn,
    saveScreenshot,
    backend,
    member,
    beforeRemoval,
  }) => {
    const context = { screen, device, recurse }
    const id = (name: string) => screen.getByTestId(name)

    beforeRemoval(async () => {
      const reactions = await backend.withPrisma((db) =>
        db.communityReaction.count({ where: { user_id: member.userId } })
      )
      expect(reactions, 'Browsing City Spotlight records no reactions').toBe(0)
    })

    await signIn()

    await log.step('Open City Spotlight from Community and verify the first ranked look')
    await openSpotlight(screen)
    saveScreenshot(
      'community-spotlight-populated',
      await screen.screenshot({ format: 'png' })
    )

    const firstNearYou = id('community-card-near-you-seed-spotlight-1')
    await scrollToSpotlightElement(context, firstNearYou, { center: true })
    await expect(firstNearYou).toHaveText('Near you')

    await log.step('Open the first ranked look detail, verify rank order, and close it')
    await openSpotlightDetail(context, 'seed-spotlight-1')
    const detail = id('community-spotlight-detail')
    const rank = detail.getByTestId('community-spotlight-detail-rank')
    const card = detail.getByTestId('community-post-card-seed-spotlight-1')
    await expect(rank).toHaveText('Rank 1')
    await expect(card).toBeVisible()
    expect(
      await isAbove(rank, card),
      'Rank 1 renders above the spotlight post card'
    ).toBe(true)

    await closeSpotlightDetail(screen)
    await expect(id('community-spotlight-detail-rank')).not.toBeVisible()

    await log.step('Load more ranked looks and confirm the seventh entry ends paging')
    await loadMoreSpotlight(context)
    const seventhNearYou = id('community-card-near-you-seed-spotlight-7')
    await scrollToSpotlightElement(context, seventhNearYou)
    await expect(seventhNearYou).toHaveText('Near you')
    await expect(id('community-spotlight-view-more')).not.toBeVisible()
  }
)
