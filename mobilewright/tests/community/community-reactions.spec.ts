// Learning path Step 142: Community post specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-142-community-post-specs
import { resetMobileE2EFlowState } from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import { openHighlightedPost } from '../../screens/community'
import { scrollDownTo } from '../../support/actions/scroll'
import { relaunchToHome } from '../../support/actions/navigation'
import { test, expect, log } from '../../support/merged-fixtures'

test(
  'reaction counts follow a change, cold start and removal',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/community-reactions.yaml' },
      { type: 'evidence', description: 'community-reactions' },
    ],
  },
  async ({
    device,
    screen,
    phone,
    signIn,
    bundleId,
    member,
    backend,
    recurse,
    saveScreenshot,
  }) => {
    const id = (key: string) =>
      screen.getByTestId('community-reaction-' + key + '-lookbook-5')
    const open = async () => {
      await openHighlightedPost(screen, phone, device)
      await scrollDownTo(device, recurse, id('total'))
    }
    await signIn()
    await log.step('Read the initial counts and change applause to love')
    await open()
    const read = async (key: string) => {
      const text = await id(key).getText()
      expect(text).toMatch(/\d+/)
      return Number(text?.match(/\d+/)?.[0])
    }
    const applause = await read('count-applause')
    const love = await read('count-love')
    const inspired = await read('count-inspiration')
    async function counts(selected?: 'love' | 'applause') {
      const a = applause + Number(selected === 'applause')
      const l = love + Number(selected === 'love')
      const total = a + l + inspired
      await expect(id('count-applause')).toHaveText('👏 ' + a)
      await expect(id('count-love')).toHaveText('❤️ ' + l)
      await expect(id('count-inspiration')).toHaveText('✨ ' + inspired)
      await expect(id('total')).toHaveText(
        total + (total === 1 ? ' reaction' : ' reactions')
      )
      for (const key of ['applause', 'love', 'inspiration']) {
        if (key === selected) await expect(id(key)).toBeSelected()
        else await expect(id(key)).not.toBeSelected()
      }
    }
    const persisted = async (selection: string | null) => {
      await recurse(
        () =>
          backend.withPrisma((db) =>
            db.communityReaction.findUnique({
              where: {
                user_id_post_id: { user_id: member.userId, post_id: 'lookbook-5' },
              },
              select: { selection: true },
            })
          ),
        (row) => row?.selection === selection,
        { error: 'The server did not persist the reaction change' }
      )
    }
    await counts()
    try {
      await id('applause').tap()
      await counts('applause')
      await id('love').tap()
      await counts('love')
      await persisted('love')
      await log.step('Restart the app and remove the saved reaction')
      await relaunchToHome(screen, device, bundleId!)
      await open()
      await counts('love')
      await id('love').tap()
      await counts()
      await persisted(null)
      saveScreenshot('community-reactions', await screen.screenshot({ format: 'png' }))
    } finally {
      await backend.withPrisma((db) => resetMobileE2EFlowState(db, member.userId))
    }
  }
)
