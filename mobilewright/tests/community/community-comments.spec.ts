// Learning path Step 142: Community post specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-142-community-post-specs
import {
  COMMUNITY_COMMENTS_LONG_ROOT,
  seedCommunityCommentsLongRoot,
  removeCommunityCommentsLongRoot,
} from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import { cleanupCommunityCommentFixtures } from '../../fixtures/member'
import { openHighlightedPost, enterParts } from '../../screens/community'
import { fieldText } from '../../support/actions/text'
import { scrollDownTo } from '../../support/actions/scroll'
import { test, expect, log } from '../../support/merged-fixtures'

test(
  'a member cancels a long reply, reopens a draft and publishes a discussion',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/community-comments.yaml' },
      { type: 'evidence', description: 'community-comments-discussion' },
    ],
  },
  async ({
    screen,
    device,
    phone,
    platform,
    recurse,
    backend,
    member,
    signIn,
    saveScreenshot,
  }) => {
    const context = { screen, phone, platform, recurse }
    const id = (key: string) => screen.getByTestId(key)
    const text = (value: string) => screen.getByText(value, { exact: true })
    const open = async () => {
      await id('community-card-open-lookbook-5').tap()
      await expect(id('community-post-detail')).toBeVisible()
      const comments = id('community-card-comments-lookbook-5')
      await scrollDownTo(device, recurse, comments)
      await comments.tap()
      await expect(id('comments-close')).toBeVisible()
    }
    const replyTo = async (body: string) => {
      const action = screen.getByRole('button', {
        name: new RegExp('^Reply: .*' + body + '$'),
      })
      await scrollDownTo(device, recurse, action)
      await action.tap()
      if (platform === 'android') await expect(id('comments-thread')).not.toBeVisible()
    }
    const empty = text('0 / 280 characters')
    const submit = async () => {
      await id('comment-submit').tap()
      await expect(empty).toBeVisible({ timeout: 15000 })
      await expect(id('comment-submit')).toHaveText('Send comment')
    }
    const suffix = member.userId.replaceAll('-', '').slice(-8)
    const root = 'Rainy layers ' + suffix
    const reply = 'Scarf ' + suffix
    try {
      await backend.withPrisma((db) =>
        seedCommunityCommentsLongRoot(db, cleanupCommunityCommentFixtures)
      )
      await signIn()
      await log.step('Reply to a long comment and dismiss the keyboard')
      await openHighlightedPost(screen, phone, device)
      await open()
      await replyTo(COMMUNITY_COMMENTS_LONG_ROOT)
      const banner = id('comments-reply-context')
      const longContext = new RegExp(
        '^Replying to a comment: .*' + COMMUNITY_COMMENTS_LONG_ROOT + '$'
      )
      await expect(banner).toHaveText(longContext)
      await enterParts(context, 'comment-body', ['ok'])
      await expect(id('comments-thread')).not.toBeVisible()
      await id('comment-body').clear()
      await expect(empty).toBeVisible()
      if (platform === 'android') {
        await screen.goBack()
        await recurse(
          async () => (await phone.keyboardTop()) === undefined,
          (closed) => closed,
          { error: 'The keyboard stayed open after Back' }
        )
      } else await text('Comments').tap()
      await expect(id('comments-thread')).toBeVisible()
      await expect(banner).toHaveText(longContext)
      await text('Cancel').tap()
      await expect(banner).not.toBeVisible()
      await log.step('Close and reopen a partly written comment')
      await enterParts(context, 'comment-body', [
        root.slice(0, 8),
        root.slice(8, 16),
        root.slice(16),
      ])
      await id('comments-close').tap()
      await open()
      await recurse(
        () => fieldText(id('comment-body'), platform!),
        (value) => value === root,
        { error: 'Reopening comments did not restore the full draft' }
      )
      await submit()
      await log.step('Reply to the published root and expand the discussion')
      await replyTo(root)
      await enterParts(context, 'comment-body', [reply.slice(0, 8), reply.slice(8)])
      await submit()
      const replies = screen.getByRole('button', {
        name: new RegExp('^Replies [(]1[)]: .*' + root + '$'),
      })
      await scrollDownTo(device, recurse, replies)
      await replies.tap()
      await expect(text(reply)).toBeVisible()
      saveScreenshot(
        'community-comments-discussion',
        await screen.screenshot({ format: 'png' })
      )
      await id('comments-close').tap()
      await expect(id('community-screen')).toBeVisible()
    } finally {
      await backend.withPrisma((db) =>
        removeCommunityCommentsLongRoot(db, cleanupCommunityCommentFixtures)
      )
    }
  }
)
