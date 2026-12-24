// Story CC-9.2 test owner (TEA): closet import review web E2E (9.2-REVIEW, 9.2-LOST, 9.2-RETRY).
// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
import {
  closetImportConfirmInputSchema,
  closetImportConfirmResponseSchema,
  closetImportReviewResponseSchema,
  closetImportSourcesResponseSchema,
  type ClosetImportResult,
  type ClosetImportSelection,
} from '@couture/api-client/contracts/http'
import type { InterceptNetworkCallFn } from '@seontechnologies/playwright-utils/intercept-network-call'
import type { Page } from '@playwright/test'
import sharp from 'sharp'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  FIXED_NOW,
  openFixtureShell,
  waitForShellSettled,
} from '../support/helpers/app-shell'

const AT = '2026-11-20T12:00:00.000Z'
const SHIRT = '08c5bf9a-ad71-4cce-ae9e-2fb79db59051'
const JEANS = '98bb78fe-58b3-447b-83d4-84507fbab462'
const SCARF = '11ac09ab-0011-4d1a-bc3a-9595f07781cb'

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  timezoneId: 'America/Chicago',
})

const saved = (id: string): ClosetImportResult => ({
  id,
  status: 'saved',
  garment: {
    id,
    status: 'awaiting_tags',
    category: null,
    material: null,
    comfortRange: null,
    tagsConfirmedAt: null,
    fileSizeBytes: 512,
    mimeType: 'image/webp',
    retentionStatus: 'active',
    createdAt: AT,
    committedAt: AT,
    imageAccess: null,
  },
})

async function reviewDraft() {
  const preview = async (background: string) =>
    (
      await sharp({ create: { width: 32, height: 32, channels: 4, background } })
        .webp()
        .toBuffer()
    ).toString('base64')
  const piece = {
    brand: null,
    colorFamily: null,
    preview: null,
    possibleMatches: [],
  }
  return closetImportReviewResponseSchema.parse({
    draftId: '5b1f3f1c-6d58-4a7e-9a3c-0c8f1c8e2b11',
    sourceKind: 'receipt',
    expiresAt: new Date(FIXED_NOW.getTime() + 15 * 60_000).toISOString(),
    candidates: [
      {
        ...piece,
        id: SHIRT,
        token: 'shirt-token',
        label: 'Linen shirt',
        tags: { category: 'top' },
        preview: await preview('#ac3f52'),
      },
      {
        ...piece,
        id: JEANS,
        token: 'jeans-token',
        label: 'Straight jeans',
        tags: { category: 'bottom' },
        preview: await preview('#333c83'),
      },
      {
        ...piece,
        id: SCARF,
        token: 'scarf-token',
        label: 'Wool scarf',
        tags: { category: 'accessory' },
      },
    ],
  })
}

/** Opens the review; `answers` reply to the confirms in order, and null drops the response. */
async function openReview(
  page: Page,
  interceptNetworkCall: InterceptNetworkCallFn,
  answers: (ClosetImportResult[] | null)[] = []
) {
  const { router } = await openFixtureShell(page, interceptNetworkCall, {
    mode: 'populated',
    screen: 'closet',
  })
  const draft = await reviewDraft()
  const confirms: ClosetImportSelection['items'][] = []
  void interceptNetworkCall({
    method: 'GET',
    url: '**/api/v1/wardrobe/imports/sources',
    fulfillResponse: {
      status: 200,
      body: closetImportSourcesResponseSchema.parse({
        sources: [{ id: 'fixture', kind: 'receipt' }],
      }),
    },
  })
  void interceptNetworkCall({
    method: 'POST',
    url: '**/api/v1/wardrobe/imports/review',
    fulfillResponse: { status: 200, body: draft },
  })
  void interceptNetworkCall({
    method: 'POST',
    url: '**/api/v1/wardrobe/imports/confirm',
    handler: async (route, request) => {
      confirms.push(closetImportConfirmInputSchema.parse(request.postDataJSON()).items)
      const results = answers[confirms.length - 1]
      if (!results) return route.abort('failed')
      return route.fulfill({
        json: closetImportConfirmResponseSchema.parse({ results }),
      })
    },
  })
  await page.clock.setFixedTime(FIXED_NOW)
  await page.goto('/wardrobe')
  await waitForShellSettled(page, router)
  await page.getByTestId('garment-capture-open').click()
  await page.getByTestId('closet-import-entry').click()
  const dialog = page.getByRole('dialog', { name: 'Review import' })
  await expect(dialog.getByTestId('closet-import-row-0')).toBeVisible()
  return { dialog, confirms }
}

test.describe('CC-9.2 Closet import review @local-lane', () => {
  test('[P0] [9.2-RETRY] keeps saved pieces and repeats only the unsaved one by keyboard', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { dialog, confirms } = await openReview(page, interceptNetworkCall, [
      null,
      [saved(SHIRT), { id: JEANS, status: 'in_progress' }],
      [saved(JEANS)],
    ])
    const at = (name: string) => dialog.getByTestId(`closet-import-${name}`)
    await expect(dialog.locator('img')).toHaveCount(2)
    await expect(dialog.locator('img').first()).toHaveJSProperty('naturalWidth', 32)
    await expect(at('row-2')).toContainText('No picture yet')
    await expect(at('keep-2')).toHaveCount(0)

    await at('edit-0').press('Enter')
    const category = dialog.getByRole('combobox', { name: 'Category', exact: true })
    await expect(category).toBeFocused()
    await category.selectOption('outerwear')
    await dialog.getByRole('button', { name: 'Done', exact: true }).press('Enter')
    await expect(at('edit-0')).toBeFocused()
    await at('remove-2').press('Enter')
    await expect(at('row-2')).toHaveCount(0)

    await expect(at('save')).toHaveText('Add 2 pieces')
    await at('save').press('Enter')
    await expect(at('status-0')).toContainText('Not confirmed yet')
    await expect(at('row-0')).toBeFocused()
    await at('save').press('Enter')
    await expect(at('status-0')).toHaveText('Added to your closet')
    await expect(at('row-1')).toBeFocused()
    await at('save').press('Enter')
    await expect(dialog).toHaveCount(0)

    const [first, second, third] = confirms
    expect(confirms).toHaveLength(3)
    expect(first).toEqual([
      {
        id: SHIRT,
        token: 'shirt-token',
        tags: expect.objectContaining({ category: 'outerwear' }) as unknown,
      },
      { id: JEANS, token: 'jeans-token', tags: { category: 'bottom' } },
    ])
    expect(second).toEqual(first)
    expect(third).toEqual([first![1]])
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('[P0] [9.2-RACE] cancels without saving and returns focus to the add button', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { dialog, confirms } = await openReview(page, interceptNetworkCall)
    await dialog.getByTestId('closet-import-cancel').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('garment-capture-open')).toBeFocused()
    expect(confirms).toEqual([])
  })
})
