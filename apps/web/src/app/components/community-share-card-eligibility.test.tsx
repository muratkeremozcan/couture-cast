// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
import { http } from 'msw'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import {
  POST_PATH,
  feedHandler,
  item,
  postBody,
  renderGrid,
  setupCommunityGridClock,
  setupCommunityGridSurface,
  signIn,
} from '../../test-utils/community-lookbook-grid'

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))
setupCommunityGridClock()

describe('share-card public source actions', () => {
  setupCommunityGridSurface()

  it.each([
    ['pending_review', null, false],
    ['flagged', '2026-09-01T10:00:00.000Z', false],
    ['withdrawn', '2026-09-01T10:00:00.000Z', false],
    ['published', null, false],
    ['published', '2026-09-01T10:00:00.000Z', true],
  ] as const)(
    'M2: own deep-linked %s / %s offers detail export=%s and keeps private photos out of Latest',
    async (status, publishedAt, eligible) => {
      signIn()
      const altText = 'The member photo from the deep link'
      const own = item({
        id: 'own-deep-link',
        title: 'Member photo',
        altText,
        status,
        publishedAt,
        author: { isSelf: true, displayName: 'You' },
      })
      useMswHandlers(
        feedHandler({ items: [] }),
        http.get(POST_PATH, () => postBody(own))
      )
      renderGrid({ highlightedCardId: own.id })
      if (eligible) {
        const card = await screen.findByTestId(`lookbook-card-${own.id}`)
        expect(within(card).queryByTestId('share-card-open')).toBeNull()
        await userEvent.click(within(card).getByTestId(`lookbook-open-${own.id}`))
      }
      const dialog = await screen.findByRole('dialog', { name: 'Member photo' })
      const detail = within(dialog).getByTestId('community-detail')
      expect(within(detail).getByRole('img', { name: altText })).toBeVisible()
      if (eligible) expect(within(detail).getByTestId('share-card-open')).toBeVisible()
      else {
        expect(screen.queryByTestId(`lookbook-card-${own.id}`)).toBeNull()
        expect(within(detail).queryByTestId('share-card-open')).toBeNull()
      }
    }
  )
})
